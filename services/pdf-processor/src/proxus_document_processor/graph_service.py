"""Generate an application-owned knowledge graph from one Docling document."""

from __future__ import annotations

import hashlib
import json
import logging
import os
import unicodedata
from collections.abc import Callable
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, Literal, cast

import networkx as nx
from docling_core.types.doc import DoclingDocument
from docling_graph import PipelineConfig, PipelineContext, run_pipeline
from docling_graph.llm_clients.config import (
    EffectiveModelConfig,
    resolve_effective_model_config,
)
from docling_graph.llm_clients.litellm import LiteLLMClient

from .graph_template import (
    GraphRelationshipProposal,
    GraphRelationshipSet,
    build_verified_template,
)
from .models import (
    GraphExtractionRequest,
    GraphNodeType,
    GraphProvenance,
    KnowledgeGraph,
    KnowledgeGraphEdge,
    KnowledgeGraphNode,
    RelationDefinition,
)

logger = logging.getLogger(__name__)

LLM_TEMPERATURE = 0.1
GRAPH_MAX_TOKENS = 8192
DEFAULT_REASONING_EFFORT = "low"
GRAPH_CLASS_TYPES: dict[str, GraphNodeType] = {
    "Person": "person",
    "Place": "place",
    "NamedEntity": "entity",
    "Concept": "concept",
}

RelationshipInducer = Callable[
    [str, list[KnowledgeGraphNode], list[KnowledgeGraphEdge]],
    GraphRelationshipSet,
]
PipelineRunner = Callable[..., PipelineContext]
GraphErrorCode = Literal["GRAPH_TEMPLATE_FAILED", "GRAPH_EXTRACTION_FAILED"]
ReasoningEffort = Literal["none", "minimal", "low", "medium", "high", "xhigh", "max"]
REASONING_EFFORTS: tuple[ReasoningEffort, ...] = (
    "none",
    "minimal",
    "low",
    "medium",
    "high",
    "xhigh",
    "max",
)


class ReasoningLiteLLMClient(LiteLLMClient):
    """Add OpenRouter reasoning effort to Docling Graph's LiteLLM requests."""

    def __init__(
        self,
        model_config: EffectiveModelConfig,
        reasoning_effort: ReasoningEffort,
    ) -> None:
        """Store the validated effort beside Docling Graph's resolved model configuration."""
        super().__init__(model_config)
        self._reasoning_effort = reasoning_effort

    def _build_request(
        self,
        messages: list[dict[str, str]],
        schema_json: str | None = None,
        structured_output: bool = True,
        response_top_level: Literal["object", "array"] = "object",
        response_schema_name: str = "extraction_result",
    ) -> dict[str, Any]:
        """Append reasoning after Docling Graph filters its supported request parameters."""
        # Docling filters its known keys first, so append LiteLLM's reasoning passthrough last.
        request = super()._build_request(
            messages,
            schema_json=schema_json,
            structured_output=structured_output,
            response_top_level=response_top_level,
            response_schema_name=response_schema_name,
        )
        if structured_output:
            _enforce_strict_json_schema(
                request["response_format"]["json_schema"]["schema"]
            )
        # Docling's generic OpenRouter profile is capped at 4092 tokens, which can leave
        # high-reasoning structured responses without any usable content.
        request["max_tokens"] = GRAPH_MAX_TOKENS
        request["reasoning_effort"] = self._reasoning_effort
        # LiteLLM does not yet classify GPT-5.6 Terra as reasoning-capable and otherwise drops it.
        request["allowed_openai_params"] = ["reasoning_effort"]
        return request


class GraphProcessingError(Exception):
    """Represent one stable private-API graph processing failure."""

    def __init__(self, code: GraphErrorCode, message: str) -> None:
        """Store safe error data while retaining internal causes in exception chaining."""
        super().__init__(message)
        self.code = code
        self.message = message

    def __reduce__(self) -> tuple[type[GraphProcessingError], tuple[GraphErrorCode, str]]:
        """Preserve the typed error when it crosses the graph worker process boundary."""
        return type(self), (self.code, self.message)


def _enforce_strict_json_schema(schema: Any) -> None:
    """Make every nested object comply with provider strict-output requirements in place."""
    if not isinstance(schema, dict):
        return

    properties = schema.get("properties")
    if isinstance(properties, dict):
        schema["required"] = list(properties)
        schema["additionalProperties"] = False
        for property_schema in properties.values():
            _enforce_strict_json_schema(property_schema)
    for definitions_key in ("$defs", "definitions"):
        definitions = schema.get(definitions_key)
        if isinstance(definitions, dict):
            for definition_schema in definitions.values():
                _enforce_strict_json_schema(definition_schema)
    _enforce_strict_json_schema(schema.get("items"))
    for union_key in ("anyOf", "allOf", "oneOf"):
        variants = schema.get(union_key)
        if isinstance(variants, list):
            for variant in variants:
                _enforce_strict_json_schema(variant)
    if schema.get("default") is None:
        schema.pop("default", None)


class GraphProcessor:
    """Coordinate comprehensive node extraction and global relationship synthesis."""

    def __init__(
        self,
        *,
        relationship_inducer: RelationshipInducer | None = None,
        pipeline_runner: PipelineRunner = run_pipeline,
        api_key: str | None = None,
        model: str | None = None,
        reasoning_effort: str | None = None,
    ) -> None:
        """Accept test doubles and isolated OpenRouter settings for graph generation."""
        self._relationship_inducer = relationship_inducer
        self._pipeline_runner = pipeline_runner
        configured_api_key = api_key or os.getenv("PDF_PROCESSOR_OPENROUTER_API_KEY")
        # Docling selects direct or dense extraction from these values before building a request.
        self._llm_overrides = (
            {
                "connection": {"api_key": configured_api_key},
                "generation": {
                    "temperature": LLM_TEMPERATURE,
                    "max_tokens": GRAPH_MAX_TOKENS,
                },
                "max_output_tokens": GRAPH_MAX_TOKENS,
            }
            if configured_api_key
            else None
        )
        self._model = model or os.getenv("PDF_PROCESSOR_OPENROUTER_MODEL", "openrouter/free")
        self._reasoning_effort = _parse_reasoning_effort(
            reasoning_effort
            or os.getenv(
                "PDF_PROCESSOR_OPENROUTER_REASONING_EFFORT",
                DEFAULT_REASONING_EFFORT,
            )
        )
        self._llm_client = (
            _make_reasoning_client(
                self._model,
                self._llm_overrides,
                self._reasoning_effort,
            )
            if self._llm_overrides is not None
            else None
        )

    def extract(self, request: GraphExtractionRequest) -> KnowledgeGraph:
        """Generate one complete neutral graph without retaining model intermediates."""
        try:
            document = DoclingDocument.model_validate_json(request.analysis_document)
            markdown = document.export_to_markdown()
            template, _template_source = build_verified_template(document.name)
        except Exception as error:
            logger.exception("Knowledge graph template generation failed")
            raise GraphProcessingError(
                "GRAPH_TEMPLATE_FAILED",
                "The document-specific graph template could not be generated.",
            ) from error

        try:
            if self._llm_client is None:
                raise ValueError("PDF processor OpenRouter credentials are not configured")
            with TemporaryDirectory(prefix="proxus-graph-") as directory:
                source = Path(directory) / "document.json"
                source.write_text(request.analysis_document, encoding="utf-8")
                context = self._pipeline_runner(
                    PipelineConfig(
                        source=source,
                        template=template,
                        backend="llm",
                        inference="remote",
                        processing_mode="many-to-one",
                        extraction_contract="auto",
                        model_override=self._model,
                        provider_override="openrouter",
                        llm_client=self._llm_client,
                        llm_overrides=self._llm_overrides,
                        structured_output=True,
                        llm_input_format="auto",
                        use_chunking=True,
                        # Dense requests stay sequential to respect provider in-flight/RPM budgets.
                        parallel_workers=1,
                        provenance="detailed",
                        dump_to_disk=False,
                        gc_collect=False,
                    ),
                    mode="api",
                )
            if context.knowledge_graph is None:
                raise ValueError("Docling Graph completed without a knowledge graph")

            nodes = adapt_knowledge_nodes(context.knowledge_graph, request.content_hash)
            if len(nodes) <= 1:
                return build_knowledge_graph(nodes, [], request.content_hash)

            proposals = self._propose_relationships(markdown, nodes, [])
            graph = build_knowledge_graph(nodes, proposals.relationships, request.content_hash)
            if _isolated_node_ids(graph):
                repair = self._propose_relationships(markdown, nodes, graph.edges)
                graph = build_knowledge_graph(
                    nodes,
                    [*proposals.relationships, *repair.relationships],
                    request.content_hash,
                )
            isolated = _isolated_node_ids(graph)
            if isolated:
                raise ValueError(
                    f"Relationship synthesis left {len(isolated)} isolated graph node(s)"
                )
            return graph
        except Exception as error:
            logger.exception("Knowledge graph extraction failed")
            raise GraphProcessingError(
                "GRAPH_EXTRACTION_FAILED",
                "The knowledge graph could not be extracted from this document.",
            ) from error

    def _propose_relationships(
        self,
        markdown: str,
        nodes: list[KnowledgeGraphNode],
        existing_edges: list[KnowledgeGraphEdge],
    ) -> GraphRelationshipSet:
        """Use an injected double or the configured client to connect known nodes."""
        if self._relationship_inducer is not None:
            return self._relationship_inducer(markdown, nodes, existing_edges)
        assert self._llm_client is not None
        return synthesize_relationships(markdown, nodes, existing_edges, self._llm_client)


def synthesize_relationships(
    markdown: str,
    nodes: list[KnowledgeGraphNode],
    existing_edges: list[KnowledgeGraphEdge],
    llm_client: ReasoningLiteLLMClient,
) -> GraphRelationshipSet:
    """Generate comprehensive study relationships over one complete known-node catalog."""
    raw_proposal = llm_client.get_json_response(
        prompt=_relationship_prompt(markdown, nodes, existing_edges),
        schema_json=json.dumps(GraphRelationshipSet.model_json_schema()),
        structured_output=True,
        response_top_level="object",
        response_schema_name="proxus_study_relationships",
    )
    return GraphRelationshipSet.model_validate(raw_proposal)


def _relationship_prompt(
    markdown: str,
    nodes: list[KnowledgeGraphNode],
    existing_edges: list[KnowledgeGraphEdge],
) -> dict[str, str]:
    """Build the full-document prompt that prioritizes useful connectivity over literalism."""
    node_catalog = [
        node.model_dump(
            mode="json",
            include={"id", "type", "name", "aliases", "description", "properties"},
        )
        for node in nodes
    ]
    connected_ids = {
        node_id
        for edge in existing_edges
        for node_id in (edge.source, edge.target)
    }
    isolated_ids = [node.id for node in nodes if node.id not in connected_ids]
    existing = [
        {
            "sourceId": edge.source,
            "targetId": edge.target,
            "predicate": edge.predicate,
            "label": edge.label,
        }
        for edge in existing_edges
    ]
    system = """You build a comprehensive knowledge graph that students can study on its own.

Use only the exact node IDs in the supplied catalog and connect every study-relevant node. Prefer
specific relationships such as hierarchy, membership, authorship, use, purpose, prerequisite,
cause, effect, implementation, example, application, specialization, or part-whole structure.
Relationships may be pedagogically inferred when they reasonably follow from the document, but
must remain consistent with it. Do not add nodes or external-world facts. Use concise ALL_CAPS
predicates and short labels in the document's language. Never duplicate an existing relationship,
emit a self-loop, or use vague RELATED_TO, ASSOCIATED_WITH, or CONNECTED_TO predicates."""
    user = (
        "=== NODE CATALOG ===\n"
        f"{json.dumps(node_catalog, ensure_ascii=False)}\n"
        "=== EXISTING RELATIONSHIPS ===\n"
        f"{json.dumps(existing, ensure_ascii=False)}\n"
        "=== CURRENTLY ISOLATED NODE IDS ===\n"
        f"{json.dumps(isolated_ids, ensure_ascii=False)}\n"
        "=== DOCUMENT ===\n"
        f"{markdown}\n"
        "=== END DOCUMENT ===\n\n"
        "Return only additional meaningful relationships. Ensure every isolated node receives at "
        "least one valid incoming or outgoing relationship."
    )
    return {"system": system, "user": user}


def _parse_reasoning_effort(value: str) -> ReasoningEffort:
    """Validate one environment or constructor reasoning-effort value."""
    normalized = value.strip().lower()
    if normalized not in REASONING_EFFORTS:
        allowed = ", ".join(REASONING_EFFORTS)
        raise ValueError(f"PDF processor reasoning effort must be one of: {allowed}")
    return cast(ReasoningEffort, normalized)


def _make_reasoning_client(
    model: str,
    llm_overrides: dict[str, Any],
    reasoning_effort: ReasoningEffort,
) -> ReasoningLiteLLMClient:
    """Resolve Docling Graph model settings and attach the OpenRouter reasoning adapter."""
    model_config = resolve_effective_model_config(
        "openrouter",
        model,
        overrides=llm_overrides,
    )
    return ReasoningLiteLLMClient(model_config, reasoning_effort)


def adapt_knowledge_nodes(
    graph: nx.DiGraph,
    content_hash: str,
) -> list[KnowledgeGraphNode]:
    """Remove library roots and merge duplicate node identities into the neutral contract."""
    nodes_by_identity: dict[tuple[GraphNodeType, str], KnowledgeGraphNode] = {}
    for _source_id, attributes in graph.nodes(data=True):
        node_type = GRAPH_CLASS_TYPES.get(str(attributes.get("__class__") or ""))
        name = _string_value(attributes.get("name"))
        if node_type is None or not name:
            continue
        identity = (node_type, _normalized_identity(name))
        candidate = KnowledgeGraphNode(
            id=_stable_id("node", content_hash, node_type, identity[1]),
            type=node_type,
            name=name,
            aliases=_string_list(attributes.get("aliases"), excluded={name}),
            description=_optional_string(attributes.get("description")),
            properties=_node_properties(attributes.get("properties")),
            provenance=_node_provenance(attributes.get("__provenance__")),
        )
        existing = nodes_by_identity.get(identity)
        nodes_by_identity[identity] = (
            _merge_nodes(existing, candidate) if existing is not None else candidate
        )

    return sorted(
        nodes_by_identity.values(),
        key=lambda node: (node.type, _normalized_identity(node.name), node.id),
    )


def _merge_nodes(
    existing: KnowledgeGraphNode,
    candidate: KnowledgeGraphNode,
) -> KnowledgeGraphNode:
    """Combine duplicate extracted nodes without repeating aliases or property keys."""
    description = max(
        (value for value in (existing.description, candidate.description) if value),
        key=len,
        default=None,
    )
    aliases = _string_list(
        [*existing.aliases, candidate.name, *candidate.aliases],
        excluded={existing.name},
    )
    properties = dict(existing.properties)
    seen_property_keys = {_normalized_identity(key): key for key in properties}
    for key, value in candidate.properties.items():
        normalized_key = _normalized_identity(key)
        existing_key = seen_property_keys.get(normalized_key)
        if existing_key is None:
            properties[key] = value
            seen_property_keys[normalized_key] = key
        elif len(value) > len(properties[existing_key]):
            properties[existing_key] = value

    match_priority = {"unresolved": 0, "approximate": 1, "verbatim": 2}
    provenance = GraphProvenance(
        page_numbers=sorted(
            set(existing.provenance.page_numbers) | set(candidate.provenance.page_numbers)
        ),
        match=max(
            (existing.provenance.match, candidate.provenance.match),
            key=match_priority.__getitem__,
        ),
    )
    return KnowledgeGraphNode(
        id=existing.id,
        type=existing.type,
        name=existing.name,
        aliases=aliases,
        description=description,
        properties=properties,
        provenance=provenance,
    )


def build_knowledge_graph(
    nodes: list[KnowledgeGraphNode],
    proposals: list[GraphRelationshipProposal],
    content_hash: str,
) -> KnowledgeGraph:
    """Validate, deduplicate, and order proposed relationships over known nodes."""
    nodes_by_id = {node.id: node for node in nodes}
    definitions: dict[tuple[str, GraphNodeType, GraphNodeType], RelationDefinition] = {}
    edges_by_key: dict[tuple[str, str, str], KnowledgeGraphEdge] = {}
    for proposal in proposals:
        source = nodes_by_id.get(proposal.source_id)
        target = nodes_by_id.get(proposal.target_id)
        if source is None or target is None or source.id == target.id:
            continue
        edge_key = (source.id, proposal.predicate, target.id)
        if edge_key in edges_by_key:
            continue
        edges_by_key[edge_key] = KnowledgeGraphEdge(
            id=_stable_id("edge", *edge_key),
            source=source.id,
            target=target.id,
            predicate=proposal.predicate,
            label=proposal.label,
        )
        definition_key = (proposal.predicate, source.type, target.type)
        definitions.setdefault(
            definition_key,
            RelationDefinition(
                predicate=proposal.predicate,
                label=proposal.label,
                source_type=source.type,
                target_type=target.type,
                description=proposal.description,
            ),
        )

    relations = sorted(
        definitions.values(),
        key=lambda relation: (
            relation.predicate,
            relation.source_type,
            relation.target_type,
        ),
    )
    edges = sorted(
        edges_by_key.values(),
        key=lambda edge: (edge.source, edge.predicate, edge.target),
    )
    return KnowledgeGraph(
        content_hash=content_hash,
        relations=relations,
        nodes=nodes,
        edges=edges,
    )


def _isolated_node_ids(graph: KnowledgeGraph) -> set[str]:
    """Return node IDs that participate in no accepted relationship."""
    connected_ids = {
        node_id
        for edge in graph.edges
        for node_id in (edge.source, edge.target)
    }
    return {node.id for node in graph.nodes if node.id not in connected_ids}


def _stable_id(prefix: str, *parts: str) -> str:
    """Create a compact deterministic identifier from document-owned values."""
    digest = hashlib.sha256("\x1f".join(parts).encode("utf-8")).hexdigest()[:24]
    return f"{prefix}_{digest}"


def _normalized_identity(value: str) -> str:
    """Normalize whitespace, Unicode, and case for deterministic deduplication."""
    return " ".join(unicodedata.normalize("NFKC", value).split()).casefold()


def _string_value(value: Any) -> str:
    """Return a stripped string and reject non-string extraction artifacts."""
    return value.strip() if isinstance(value, str) else ""


def _optional_string(value: Any) -> str | None:
    """Convert a possibly empty extraction field into an optional string."""
    normalized = _string_value(value)
    return normalized or None


def _string_list(value: Any, *, excluded: set[str] | None = None) -> list[str]:
    """Normalize a primitive string list while preserving first-seen order."""
    if not isinstance(value, list):
        return []
    seen = {_normalized_identity(item) for item in excluded or set()}
    result: list[str] = []
    for item in value:
        normalized = _string_value(item)
        key = _normalized_identity(normalized)
        if normalized and key not in seen:
            result.append(normalized)
            seen.add(key)
    return result


def _node_properties(value: Any) -> dict[str, str]:
    """Flatten components while deduplicating property keys case-insensitively."""
    if not isinstance(value, list):
        return {}
    properties: dict[str, str] = {}
    seen: set[str] = set()
    for item in value:
        if not isinstance(item, dict):
            continue
        key = _string_value(item.get("key"))
        property_value = _string_value(item.get("value"))
        normalized_key = _normalized_identity(key)
        if key and property_value and normalized_key not in seen:
            properties[key] = property_value
            seen.add(normalized_key)
    return properties


def _node_provenance(value: Any) -> GraphProvenance:
    """Reduce Docling's compact provenance views to pages and a stable match class."""
    if not isinstance(value, dict):
        return GraphProvenance()
    raw_views = value.get("sources") if value.get("multi_document") else [value]
    views = [view for view in raw_views or [] if isinstance(view, dict)]
    pages = sorted(
        {
            page
            for view in views
            for page in view.get("pages", [])
            if isinstance(page, int) and not isinstance(page, bool) and page > 0
        }
    )
    if any(view.get("match") == "verbatim" for view in views):
        match = "verbatim"
    elif any(
        view.get("approximate") or view.get("match") in {"observed", "reconciled", "derived"}
        for view in views
    ):
        match = "approximate"
    else:
        match = "unresolved"
    return GraphProvenance(page_numbers=pages, match=match)
