"""Tests for comprehensive study-node extraction and relationship synthesis."""

import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any, get_args

import networkx as nx
import pytest
from docling_core.types.doc import DocItemLabel, DoclingDocument
from docling_graph import PipelineConfig, run_pipeline
from pydantic import ValidationError

from proxus_document_processor.graph_service import GraphProcessingError, GraphProcessor
from proxus_document_processor.graph_template import (
    GraphRelationshipProposal,
    GraphRelationshipSet,
    build_verified_template,
)
from proxus_document_processor.models import GraphExtractionRequest

CONTENT_HASH = "a" * 64


def test_relationship_proposal_normalizes_predicate_and_rejects_empty_values() -> None:
    """WHAT: Verifies the global relationship contract produces stable predicates and rejects
    unusable structured-output values before graph assembly.

    HOW:
    1. Creates a proposal whose predicate contains lowercase words and whitespace.
    2. Verifies the proposal normalizes it to the public ALL_CAPS identifier format.
    3. Attempts to create another proposal with an empty source ID.
    4. Verifies Pydantic rejects that invalid endpoint at the structured boundary.
    """
    proposal = _relationship("source", "target", "uses technology", "uses")

    assert proposal.predicate == "USES_TECHNOLOGY"
    with pytest.raises(ValidationError):
        _relationship("", "target", "USES", "uses")


def test_template_generation_verifies_fixed_comprehensive_nodes() -> None:
    """WHAT: Verifies TemplateGen emits one runnable fixed ontology without document-specific
    relationship fields that could limit later graph connectivity.

    HOW:
    1. Builds the fixed study template with a representative document title.
    2. Builds JSON Schema for every entity class independently, matching dense extraction.
    3. Builds the root JSON Schema to prove the verified template is executable.
    4. Verifies the four fixed node classes and NodeProperty component are present.
    5. Verifies the source describes comprehensive concepts and contains no dynamic graph
       reference fields.
    """
    template, source = build_verified_template("Graph lesson")

    for field_name in ("people", "places", "entities", "concepts"):
        entity_model = get_args(template.model_fields[field_name].annotation)[0]
        assert entity_model.__pydantic_complete__
        entity_model.model_json_schema()
    json_schema = template.model_json_schema()

    assert template.__name__ == "StudyDocument"
    assert {"Person", "Place", "NamedEntity", "Concept", "NodeProperty"} <= set(
        json_schema["$defs"]
    )
    assert set(json_schema["$defs"]["Person"]["properties"]) == {
        "name",
        "aliases",
        "description",
        "properties",
    }
    assert "Every distinct study-relevant idea" in source
    entity_schemas = {
        name: json_schema["$defs"][name]
        for name in ("Person", "Place", "NamedEntity", "Concept")
    }
    assert '"graph_reference": true' not in json.dumps(entity_schemas)


def test_graph_processor_returns_deduplicated_connected_graph() -> None:
    """WHAT: Verifies the processor extracts fixed nodes, merges duplicate identities and
    properties, and builds only valid deduplicated relationships over known IDs.

    HOW:
    1. Builds a minimal DoclingDocument whose text contains Ada creating GraphDB.
    2. Injects an API pipeline double returning duplicate Ada nodes, one GraphDB node, containment
       edges, repeated aliases, repeated property keys, and complementary provenance.
    3. Injects a relationship double returning one valid edge, its duplicate, an unknown endpoint,
       and a self-loop.
    4. Verifies auto extraction, gleaning, sequential model calls, isolated credentials,
       temperature, low reasoning, the resolved output budget, and provider-compatible strict
       schemas reach the shared model client.
    5. Verifies duplicate nodes, aliases, properties, relations, and edges collapse while the most
       useful description and combined provenance survive.
    """
    document = DoclingDocument(name="graph-lesson")
    document.add_text(DocItemLabel.PARAGRAPH, "Ada created GraphDB.")

    def run_fake_pipeline(config: Any, *, mode: str) -> SimpleNamespace:
        """Validate reliable model settings and return duplicate nodes without live calls."""
        assert mode == "api"
        assert config.template.__name__ == "StudyDocument"
        assert config.extraction_contract == "auto"
        assert config.gleaning_enabled is True
        assert config.parallel_workers == 1
        assert config.llm_overrides.connection.api_key.get_secret_value() == "graph-secret"
        assert config.llm_overrides.generation.temperature == 0.1
        assert config.llm_overrides.generation.max_tokens == 8192
        assert config.llm_overrides.max_output_tokens == 8192
        for schema, response_schema_name in (
            (config.template.model_json_schema(), "dense_skeleton"),
            (GraphRelationshipSet.model_json_schema(), "proxus_study_relationships"),
        ):
            request = config.llm_client._build_request(
                [{"role": "user", "content": "Extract the graph."}],
                schema_json=json.dumps(schema),
                response_schema_name=response_schema_name,
            )
            _assert_strict_json_schema(request["response_format"]["json_schema"]["schema"])
            assert request["max_tokens"] == 8192
            assert request["reasoning_effort"] == "low"
            assert request["allowed_openai_params"] == ["reasoning_effort"]
        return SimpleNamespace(knowledge_graph=_duplicate_node_graph())

    def connect_nodes(
        _markdown: str,
        nodes: list[Any],
        existing_edges: list[Any],
    ) -> GraphRelationshipSet:
        """Return valid and invalid variants to exercise deterministic relationship filtering."""
        assert not existing_edges
        ada = next(node for node in nodes if node.name == "Ada")
        graph_db = next(node for node in nodes if node.name == "GraphDB")
        relationship = _relationship(ada.id, graph_db.id, "CREATED", "created")
        return GraphRelationshipSet(
            relationships=[
                relationship,
                relationship,
                _relationship("unknown", graph_db.id, "CREATED", "created"),
                _relationship(ada.id, ada.id, "DESCRIBES", "describes"),
            ]
        )

    processor = GraphProcessor(
        relationship_inducer=connect_nodes,
        pipeline_runner=run_fake_pipeline,
        api_key="graph-secret",
        model="openai/gpt-5.6-terra",
        reasoning_effort="low",
    )
    result = processor.extract(
        GraphExtractionRequest(
            content_hash=CONTENT_HASH,
            analysis_document=document.model_dump_json(by_alias=True),
        )
    )

    assert [node.name for node in result.nodes] == ["GraphDB", "Ada"]
    ada = next(node for node in result.nodes if node.name == "Ada")
    assert ada.aliases == ["A. Lovelace", "Augusta Ada"]
    assert ada.description == "Creator and mathematician in this lesson."
    assert ada.properties == {"role": "mathematician"}
    assert ada.provenance.page_numbers == [1, 2]
    assert ada.provenance.match == "verbatim"
    assert [(relation.predicate, relation.label) for relation in result.relations] == [
        ("CREATED", "created")
    ]
    assert len(result.edges) == 1
    assert result.edges[0].source == ada.id


def test_graph_processor_repairs_isolated_nodes_once() -> None:
    """WHAT: Verifies relationship synthesis receives one focused corrective pass when the first
    result leaves a known study node isolated.

    HOW:
    1. Builds a document and pipeline graph containing Ada, GraphDB, and London.
    2. Makes the first relationship response connect only Ada and GraphDB.
    3. Verifies the second response receives that existing edge and connects London.
    4. Verifies the completed graph contains two edges and no generation failure.
    """
    document = DoclingDocument(name="repair-lesson")
    document.add_text(DocItemLabel.PARAGRAPH, "Ada created GraphDB while working in London.")
    calls: list[int] = []

    def run_fake_pipeline(_config: Any, *, mode: str) -> SimpleNamespace:
        """Return three known nodes so the first relationship response is incomplete."""
        assert mode == "api"
        return SimpleNamespace(knowledge_graph=_three_node_graph())

    def connect_nodes(
        _markdown: str,
        nodes: list[Any],
        existing_edges: list[Any],
    ) -> GraphRelationshipSet:
        """Connect the final isolated node only after receiving the existing graph."""
        calls.append(len(existing_edges))
        ada = next(node for node in nodes if node.name == "Ada")
        graph_db = next(node for node in nodes if node.name == "GraphDB")
        london = next(node for node in nodes if node.name == "London")
        relationship = (
            _relationship(ada.id, graph_db.id, "CREATED", "created")
            if not existing_edges
            else _relationship(ada.id, london.id, "WORKED_IN", "worked in")
        )
        return GraphRelationshipSet(relationships=[relationship])

    result = GraphProcessor(
        relationship_inducer=connect_nodes,
        pipeline_runner=run_fake_pipeline,
        api_key="graph-secret",
    ).extract(
        GraphExtractionRequest(
            content_hash=CONTENT_HASH,
            analysis_document=document.model_dump_json(by_alias=True),
        )
    )

    assert calls == [0, 1]
    assert {edge.predicate for edge in result.edges} == {"CREATED", "WORKED_IN"}


def test_graph_processor_rejects_graph_that_remains_disconnected() -> None:
    """WHAT: Verifies the processor never returns a multi-node graph that remains disconnected
    after its one approved corrective model pass.

    HOW:
    1. Builds a two-node document and injects a matching pipeline graph.
    2. Returns an empty relationship set from both the initial and corrective calls.
    3. Captures the stable extraction error after exactly two attempts.
    4. Verifies callers receive the existing public error code rather than a sparse graph.
    """
    document = DoclingDocument(name="disconnected-lesson")
    document.add_text(DocItemLabel.PARAGRAPH, "Ada studies GraphDB.")
    calls = 0

    def run_fake_pipeline(_config: Any, *, mode: str) -> SimpleNamespace:
        """Return two valid nodes without relying on a live extractor."""
        assert mode == "api"
        return SimpleNamespace(knowledge_graph=_two_node_graph())

    def omit_relationships(
        _markdown: str,
        _nodes: list[Any],
        _existing_edges: list[Any],
    ) -> GraphRelationshipSet:
        """Return no relationships so the quality gate is exercised."""
        nonlocal calls
        calls += 1
        return GraphRelationshipSet(relationships=[])

    with pytest.raises(GraphProcessingError) as captured:
        GraphProcessor(
            relationship_inducer=omit_relationships,
            pipeline_runner=run_fake_pipeline,
            api_key="graph-secret",
        ).extract(
            GraphExtractionRequest(
                content_hash=CONTENT_HASH,
                analysis_document=document.model_dump_json(by_alias=True),
            )
        )

    assert calls == 2
    assert captured.value.code == "GRAPH_EXTRACTION_FAILED"


def test_graph_processor_defaults_reasoning_effort_to_low(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """WHAT: Verifies graph generation preserves structured output space with low reasoning when
    its dedicated environment variable is absent.

    HOW:
    1. Removes PDF_PROCESSOR_OPENROUTER_REASONING_EFFORT from the isolated environment.
    2. Creates a processor without credentials so no provider client or live request is created.
    3. Verifies the processor stores the documented low-reasoning default.
    """
    monkeypatch.delenv("PDF_PROCESSOR_OPENROUTER_REASONING_EFFORT", raising=False)

    processor = GraphProcessor()

    assert processor._reasoning_effort == "low"


def test_docling_graph_runs_fixed_template_against_stored_document(tmp_path: Path) -> None:
    """WHAT: Verifies the pinned Docling Graph pipeline accepts the fixed node-only template and
    stored DoclingDocument JSON without repeating PDF conversion or calling a live model.

    HOW:
    1. Builds and verifies the fixed template without document-specific relationship fields.
    2. Serializes a minimal DoclingDocument fixture to a temporary JSON file.
    3. Runs Docling Graph in API/direct mode with a static client returning Ada and GraphDB.
    4. Verifies the pipeline emits both nodes and its technical root using only containment edges.
    """
    template, _source = build_verified_template("Graph lesson")
    document = DoclingDocument(name="Graph lesson")
    document.add_text(DocItemLabel.PARAGRAPH, "Ada studies GraphDB.")
    document_path = tmp_path / "document.json"
    document_path.write_text(document.model_dump_json(by_alias=True), encoding="utf-8")

    context = run_pipeline(
        PipelineConfig(
            source=document_path,
            template=template,
            backend="llm",
            inference="remote",
            llm_client=_StaticGraphClient(),
            extraction_contract="direct",
            use_chunking=False,
            llm_input_format="markdown",
            gleaning_enabled=False,
            provenance="detailed",
            dump_to_disk=False,
            gc_collect=False,
        ),
        mode="api",
    )

    assert context.knowledge_graph is not None
    assert {data["__class__"] for _, data in context.knowledge_graph.nodes(data=True)} == {
        "StudyDocument",
        "Person",
        "Concept",
    }
    assert {
        data["label"] for _, _, data in context.knowledge_graph.edges(data=True)
    } == {"CONTAINS_PERSON", "CONTAINS_CONCEPT"}


def test_graph_processor_maps_invalid_analysis_to_template_failure() -> None:
    """WHAT: Verifies corrupt stored analysis is rejected through the stable template-failure
    contract before Docling Graph or relationship synthesis can run.

    HOW:
    1. Creates a processor with a relationship double that would fail if called.
    2. Sends syntactically valid JSON that is not a valid DoclingDocument.
    3. Captures the processor's safe GraphProcessingError.
    4. Verifies GRAPH_TEMPLATE_FAILED is returned without exposing validation internals.
    """

    def unexpected_inducer(
        _markdown: str,
        _nodes: list[Any],
        _existing_edges: list[Any],
    ) -> GraphRelationshipSet:
        """Fail if corrupt analysis reaches relationship synthesis."""
        raise AssertionError("relationship inducer must not run")

    processor = GraphProcessor(relationship_inducer=unexpected_inducer)

    with pytest.raises(GraphProcessingError) as captured:
        processor.extract(
            GraphExtractionRequest(content_hash=CONTENT_HASH, analysis_document='{"bad": true}')
        )

    assert captured.value.code == "GRAPH_TEMPLATE_FAILED"
    assert captured.value.message == (
        "The document-specific graph template could not be generated."
    )


def test_graph_processor_requires_its_isolated_openrouter_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """WHAT: Verifies graph extraction cannot fall back to a legacy or backend-owned OpenRouter
    credential when its processor-specific key is absent.

    HOW:
    1. Removes PDF_PROCESSOR_OPENROUTER_API_KEY from the isolated test environment.
    2. Builds a valid DoclingDocument so processing reaches the model boundary.
    3. Calls the default GraphProcessor without injecting an API key.
    4. Verifies generation stops through the stable graph-extraction error before Docling Graph can
       use LiteLLM's provider-level environment fallback.
    """
    monkeypatch.delenv("PDF_PROCESSOR_OPENROUTER_API_KEY", raising=False)
    document = DoclingDocument(name="missing-credential")
    document.add_text(DocItemLabel.PARAGRAPH, "Ada studies GraphDB.")

    with pytest.raises(GraphProcessingError) as captured:
        GraphProcessor().extract(
            GraphExtractionRequest(
                content_hash=CONTENT_HASH,
                analysis_document=document.model_dump_json(by_alias=True),
            )
        )

    assert captured.value.code == "GRAPH_EXTRACTION_FAILED"


def _relationship(
    source_id: str,
    target_id: str,
    predicate: str,
    label: str,
) -> GraphRelationshipProposal:
    """Create one concise relationship proposal shared by deterministic tests."""
    return GraphRelationshipProposal(
        source_id=source_id,
        target_id=target_id,
        predicate=predicate,
        label=label,
        description=f"{label} relationship",
    )


def _duplicate_node_graph() -> nx.DiGraph:
    """Build a graph containing duplicate Ada identities and repeated property keys."""
    graph = _two_node_graph()
    graph.nodes["person"]["aliases"] = ["A. Lovelace", "Ada", "A. Lovelace"]
    graph.nodes["person"]["description"] = "Creator."
    graph.nodes["person"]["properties"] = [
        {"key": "role", "value": "author"},
        {"key": "Role", "value": "writer"},
    ]
    graph.nodes["person"]["__provenance__"] = {
        "match": "observed",
        "pages": [1],
        "approximate": True,
    }
    graph.add_node(
        "duplicate-person",
        __class__="Person",
        name=" ADA ",
        aliases=["Augusta Ada"],
        description="Creator and mathematician in this lesson.",
        properties=[{"key": "ROLE", "value": "mathematician"}],
        __provenance__={"match": "verbatim", "pages": [2]},
    )
    graph.add_edge("root", "duplicate-person", label="CONTAINS_PERSON")
    return graph


def _two_node_graph() -> nx.DiGraph:
    """Build one technical root with representative Person and Concept nodes."""
    graph = nx.DiGraph()
    graph.add_node("root", __class__="StudyDocument", title="Graph lesson")
    graph.add_node(
        "person",
        __class__="Person",
        name="Ada",
        aliases=[],
        description="Creator in this lesson.",
        properties=[],
        __provenance__={"match": "verbatim", "pages": [1]},
    )
    graph.add_node(
        "concept",
        __class__="Concept",
        name="GraphDB",
        aliases=[],
        description="A graph database concept.",
        properties=[],
        __provenance__={"match": "observed", "pages": [1], "approximate": True},
    )
    graph.add_edge("root", "person", label="CONTAINS_PERSON")
    graph.add_edge("root", "concept", label="CONTAINS_CONCEPT")
    return graph


def _three_node_graph() -> nx.DiGraph:
    """Extend the representative graph with one Place requiring relationship repair."""
    graph = _two_node_graph()
    graph.add_node(
        "place",
        __class__="Place",
        name="London",
        aliases=[],
        description="Ada's workplace.",
        properties=[],
        __provenance__={"match": "verbatim", "pages": [1]},
    )
    graph.add_edge("root", "place", label="CONTAINS_PLACE")
    return graph


def _assert_strict_json_schema(schema: Any) -> None:
    """Assert recursively that one schema satisfies strict provider object requirements."""
    if not isinstance(schema, dict):
        return

    properties = schema.get("properties")
    if isinstance(properties, dict):
        assert schema.get("required") == list(properties)
        assert schema.get("additionalProperties") is False
        for property_schema in properties.values():
            _assert_strict_json_schema(property_schema)
    for definitions_key in ("$defs", "definitions"):
        definitions = schema.get(definitions_key)
        if isinstance(definitions, dict):
            for definition_schema in definitions.values():
                _assert_strict_json_schema(definition_schema)
    _assert_strict_json_schema(schema.get("items"))
    for union_key in ("anyOf", "allOf", "oneOf"):
        variants = schema.get(union_key)
        if isinstance(variants, list):
            for variant in variants:
                _assert_strict_json_schema(variant)
    assert "default" not in schema or schema["default"] is not None


class _StaticGraphClient:
    """Return one schema-valid fixed-node extraction for the integration test."""

    def get_json_response(
        self,
        prompt: Any,
        schema_json: str,
        structured_output: bool = True,
        response_top_level: str = "object",
        response_schema_name: str = "extraction_result",
    ) -> dict[str, Any]:
        """Return fixed data while accepting the Docling Graph client call signature."""
        assert prompt
        assert schema_json
        assert structured_output
        assert response_top_level == "object"
        assert response_schema_name
        return {
            "title": "Graph lesson",
            "people": [
                {
                    "name": "Ada",
                    "aliases": [],
                    "description": "Creator in this lesson.",
                    "properties": [],
                }
            ],
            "places": [],
            "entities": [],
            "concepts": [
                {
                    "name": "GraphDB",
                    "aliases": [],
                    "description": "A graph database concept.",
                    "properties": [],
                }
            ],
        }
