"""Generate an application-owned knowledge graph from one Docling document."""

from __future__ import annotations

import hashlib
import json
import logging
import os
from collections.abc import Callable
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, Literal

import networkx as nx
from docling_core.types.doc import DoclingDocument
from docling_graph import PipelineConfig, PipelineContext, run_pipeline
from docling_graph.templategen import build_llm_call_fn

from .graph_template import (
    RelationSchemaProposal,
    ValidatedGraphSchema,
    build_verified_template,
    validate_relation_schema,
)
from .models import (
    GraphExtractionRequest,
    GraphNodeType,
    GraphProvenance,
    KnowledgeGraph,
    KnowledgeGraphEdge,
    KnowledgeGraphNode,
)

logger = logging.getLogger(__name__)

RELATION_WINDOW_CHARS = 24_000
GRAPH_CLASS_TYPES: dict[str, GraphNodeType] = {
    "Person": "person",
    "Place": "place",
    "NamedEntity": "entity",
    "Concept": "concept",
}

RelationInducer = Callable[[str], list[RelationSchemaProposal]]
PipelineRunner = Callable[..., PipelineContext]
GraphErrorCode = Literal["GRAPH_TEMPLATE_FAILED", "GRAPH_EXTRACTION_FAILED"]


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


class GraphProcessor:
    """Coordinate relation induction, verified template generation, and graph extraction."""

    def __init__(
        self,
        *,
        relation_inducer: RelationInducer | None = None,
        pipeline_runner: PipelineRunner = run_pipeline,
        model: str | None = None,
    ) -> None:
        """Accept deterministic doubles while defaulting to OpenRouter-backed Docling Graph."""
        self._relation_inducer = relation_inducer
        self._pipeline_runner = pipeline_runner
        self._model = model or os.getenv("OPENROUTER_MODEL", "openrouter/free")

    def extract(self, request: GraphExtractionRequest) -> KnowledgeGraph:
        """Generate one neutral graph without retaining the source or generated template."""
        try:
            document = DoclingDocument.model_validate_json(request.analysis_document)
            markdown = document.export_to_markdown()
            proposals = self._induce_relations(markdown)
            schema = validate_relation_schema(proposals, markdown)
            template, _template_source = build_verified_template(schema, document.name)
        except Exception as error:
            logger.exception("Knowledge graph template generation failed")
            raise GraphProcessingError(
                "GRAPH_TEMPLATE_FAILED",
                "The document-specific graph schema could not be generated.",
            ) from error

        try:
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
                        structured_output=True,
                        llm_input_format="auto",
                        use_chunking=True,
                        gleaning_enabled=False,
                        provenance="detailed",
                        dump_to_disk=False,
                        gc_collect=False,
                    ),
                    mode="api",
                )
            if context.knowledge_graph is None:
                raise ValueError("Docling Graph completed without a knowledge graph")
            return adapt_knowledge_graph(context.knowledge_graph, schema, request.content_hash)
        except Exception as error:
            logger.exception("Knowledge graph extraction failed")
            raise GraphProcessingError(
                "GRAPH_EXTRACTION_FAILED",
                "The knowledge graph could not be extracted from this document.",
            ) from error

    def _induce_relations(self, markdown: str) -> list[RelationSchemaProposal]:
        """Use an injected test double or the configured remote LLM relation inducer."""
        if self._relation_inducer is not None:
            return self._relation_inducer(markdown)
        return induce_relation_schema(markdown, self._model)


def induce_relation_schema(markdown: str, model: str) -> list[RelationSchemaProposal]:
    """Induce relation types over bounded windows while keeping node classes fixed."""
    llm_call = build_llm_call_fn("openrouter", model, structured_output=True)
    schema_json = json.dumps(RelationSchemaProposal.model_json_schema())
    proposals: list[RelationSchemaProposal] = []
    for index, window in enumerate(split_relation_windows(markdown), start=1):
        raw_proposal = llm_call(
            prompt={
                "system": _relation_system_prompt(),
                "user": f"Analyze this document fragment:\n\n{window}",
            },
            schema_json=schema_json,
            context=f"proxus_relation_schema_{index}",
        )
        proposals.append(RelationSchemaProposal.model_validate(raw_proposal))
    return proposals


def split_relation_windows(text: str, max_chars: int = RELATION_WINDOW_CHARS) -> list[str]:
    """Split long source text at paragraph boundaries without dropping any content."""
    if not text.strip():
        return []
    windows: list[str] = []
    start = 0
    while start < len(text):
        end = min(start + max_chars, len(text))
        if end < len(text):
            paragraph_end = text.rfind("\n\n", start, end)
            if paragraph_end > start:
                end = paragraph_end
        window = text[start:end].strip()
        if window:
            windows.append(window)
        start = end
        while start < len(text) and text[start].isspace():
            start += 1
    return windows


def adapt_knowledge_graph(
    graph: nx.DiGraph,
    schema: ValidatedGraphSchema,
    content_hash: str,
) -> KnowledgeGraph:
    """Remove library-specific roots and attributes from a Docling NetworkX graph."""
    node_id_map: dict[Any, str] = {}
    node_type_map: dict[Any, GraphNodeType] = {}
    nodes: list[KnowledgeGraphNode] = []
    for source_id, attributes in graph.nodes(data=True):
        node_type = GRAPH_CLASS_TYPES.get(str(attributes.get("__class__") or ""))
        name = _string_value(attributes.get("name"))
        if node_type is None or not name:
            continue
        node_id = _stable_id("node", content_hash, node_type, name.casefold())
        node_id_map[source_id] = node_id
        node_type_map[source_id] = node_type
        nodes.append(
            KnowledgeGraphNode(
                id=node_id,
                type=node_type,
                name=name,
                aliases=_string_list(attributes.get("aliases"), excluded={name}),
                description=_optional_string(attributes.get("description")),
                properties=_node_properties(attributes.get("properties")),
                provenance=_node_provenance(attributes.get("__provenance__")),
            )
        )

    definitions = {
        (relation.predicate, relation.source_type, relation.target_type): relation
        for relation in schema.relations
    }
    edges: list[KnowledgeGraphEdge] = []
    seen_edges: set[tuple[str, str, str]] = set()
    for source, target, attributes in graph.edges(data=True):
        source_id = node_id_map.get(source)
        target_id = node_id_map.get(target)
        predicate = str(attributes.get("label") or "")
        definition = definitions.get(
            (predicate, node_type_map.get(source), node_type_map.get(target))
        )
        if source_id is None or target_id is None or definition is None:
            continue
        key = (source_id, predicate, target_id)
        if key in seen_edges:
            continue
        seen_edges.add(key)
        edges.append(
            KnowledgeGraphEdge(
                id=_stable_id("edge", *key),
                source=source_id,
                target=target_id,
                predicate=predicate,
                label=definition.label,
            )
        )

    nodes.sort(key=lambda node: (node.type, node.name.casefold(), node.id))
    edges.sort(key=lambda edge: (edge.source, edge.predicate, edge.target))
    return KnowledgeGraph(
        content_hash=content_hash,
        relations=schema.relation_definitions(),
        nodes=nodes,
        edges=edges,
    )


def _relation_system_prompt() -> str:
    """Describe the fixed ontology and the evidence contract for schema induction."""
    return """You design a compact study graph schema for one PDF fragment.

The node types are fixed and cannot be extended:
- person: specifically named natural persons only.
- place: specifically named physical or administrative locations only.
- entity: named organizations, institutions, products, laws, standards, or systems.
- concept: domain-specific ideas, methods, doctrines, technologies, or technical terms.

Propose only relationships that carry important meaning in this document. Each predicate must be
an ALL_CAPS verb phrase, its label must be a short human-readable verb/action, and its source and
target must use the fixed types. Never emit RELATED_TO, ASSOCIATED_WITH, CONNECTED_TO, containment,
or relationships inferred only from proximity. Evidence must be a short exact quote from the
fragment that includes the action. Return at most five exact source examples for each node type.
Do not invent facts or introduce new node categories."""


def _stable_id(prefix: str, *parts: str) -> str:
    """Create a compact deterministic identifier from document-owned values."""
    digest = hashlib.sha256("\x1f".join(parts).encode("utf-8")).hexdigest()[:24]
    return f"{prefix}_{digest}"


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
    excluded_values = {item.casefold() for item in excluded or set()}
    result: list[str] = []
    seen = set(excluded_values)
    for item in value:
        normalized = _string_value(item)
        key = normalized.casefold()
        if normalized and key not in seen:
            result.append(normalized)
            seen.add(key)
    return result


def _node_properties(value: Any) -> dict[str, str]:
    """Flatten generated NodeProperty components into the neutral record contract."""
    if not isinstance(value, list):
        return {}
    properties: dict[str, str] = {}
    for item in value:
        if not isinstance(item, dict):
            continue
        key = _string_value(item.get("key"))
        property_value = _string_value(item.get("value"))
        if key and property_value and key not in properties:
            properties[key] = property_value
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
