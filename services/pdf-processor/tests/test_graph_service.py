"""Tests for controlled graph schema generation and neutral graph adaptation."""

from pathlib import Path
from types import SimpleNamespace
from typing import Any, get_args

import networkx as nx
import pytest
from docling_core.types.doc import DocItemLabel, DoclingDocument
from docling_graph import PipelineConfig, run_pipeline

from proxus_document_processor.graph_service import (
    GraphProcessingError,
    GraphProcessor,
    split_relation_windows,
)
from proxus_document_processor.graph_template import (
    RelationProposal,
    RelationSchemaProposal,
    ValidatedGraphSchema,
    build_verified_template,
    validate_relation_schema,
)
from proxus_document_processor.models import GraphExtractionRequest

CONTENT_HASH = "a" * 64


def test_relation_schema_keeps_only_grounded_specific_relations() -> None:
    """WHAT: Verifies that dynamic schema validation preserves fixed node types while rejecting
    generic, duplicated, and non-verbatim relationship proposals before template generation.

    HOW:
    1. Builds one source sentence naming Ada, London, and GraphDB with an explicit creation action.
    2. Proposes a grounded CREATED relation, its duplicate, a generic RELATED_TO relation, and an
       ungrounded REGULATES relation whose evidence does not occur in the source.
    3. Includes both source-grounded and invented examples for the fixed node categories.
    4. Validates and merges the proposal through the deterministic schema boundary.
    5. Verifies only CREATED remains and only verbatim examples survive.
    """
    source = "Ada created GraphDB in London."
    proposal = RelationSchemaProposal(
        person_examples=["Ada", "Grace"],
        place_examples=["London"],
        concept_examples=["GraphDB"],
        relations=[
            _relation("CREATED", "person", "concept", "Ada created GraphDB"),
            _relation("CREATED", "person", "concept", "Ada created GraphDB"),
            _relation("RELATED_TO", "person", "place", "Ada created GraphDB"),
            _relation("REGULATES", "entity", "concept", "A missing quote"),
        ],
    )

    schema = validate_relation_schema([proposal], source)

    assert [relation.predicate for relation in schema.relations] == ["CREATED"]
    assert schema.examples == {
        "person": ["Ada"],
        "place": ["London"],
        "entity": [],
        "concept": ["GraphDB"],
    }


def test_template_generation_verifies_fixed_entities_and_dynamic_edge() -> None:
    """WHAT: Verifies that TemplateGen renders and fully verifies a runnable Pydantic template
    whose ontology contains the four controlled node classes and one document-specific edge.

    HOW:
    1. Creates a validated schema containing one Person-to-Concept CREATED relationship.
    2. Generates the template through draft repair, deterministic rendering, and verification.
    3. Builds JSON Schema for every fixed entity model independently, matching dense extraction.
    4. Builds the returned root model's JSON Schema to prove it is executable by Docling Graph.
    5. Verifies all fixed entity classes, the embedded NodeProperty component, and the CREATED
       edge metadata are present in the generated schema source.
    """
    schema = ValidatedGraphSchema(
        relations=[_relation("CREATED", "person", "concept", "Ada created GraphDB")],
        examples={"person": ["Ada"], "place": [], "entity": [], "concept": ["GraphDB"]},
    )

    template, source = build_verified_template(schema, "Graph lesson")
    for field_name in ("people", "places", "entities", "concepts"):
        entity_model = get_args(template.model_fields[field_name].annotation)[0]
        assert entity_model.__pydantic_complete__
        entity_model.model_json_schema()
    json_schema = template.model_json_schema()

    assert template.__name__ == "StudyDocument"
    assert {"Person", "Place", "NamedEntity", "Concept", "NodeProperty"} <= set(
        json_schema["$defs"]
    )
    assert json_schema["$defs"]["Person"]["properties"]["created"]["edge_label"] == "CREATED"
    assert "Person --CREATED--> Concept" in source


def test_graph_processor_returns_neutral_graph_from_stored_docling_json() -> None:
    """WHAT: Verifies the full processor boundary accepts stored Docling JSON, builds the dynamic
    schema, invokes Docling Graph, and returns only the application-owned graph representation.

    HOW:
    1. Builds a minimal DoclingDocument whose text contains Ada creating GraphDB.
    2. Injects a deterministic relation inducer so no live model is called.
    3. Injects a pipeline double that verifies API mode and returns a NetworkX graph containing a
       root node, fixed-class nodes, properties, aliases, provenance, and one CREATED edge.
    4. Calls GraphProcessor.extract with a stable content hash and the serialized document.
    5. Verifies the root and containment edge are removed, IDs are deterministic, properties and
       page provenance survive, and the dynamic relationship uses its display label.
    """
    document = DoclingDocument(name="graph-lesson")
    document.add_text(DocItemLabel.PARAGRAPH, "Ada created GraphDB.")

    def induce_relations(_markdown: str) -> list[RelationSchemaProposal]:
        """Return one deterministic grounded schema proposal for the processor test."""
        return [
            RelationSchemaProposal(
                person_examples=["Ada"],
                concept_examples=["GraphDB"],
                relations=[_relation("CREATED", "person", "concept", "Ada created GraphDB")],
            )
        ]

    def run_fake_pipeline(config: Any, *, mode: str) -> SimpleNamespace:
        """Return a representative Docling NetworkX graph without making model calls."""
        assert mode == "api"
        assert config.template.__name__ == "StudyDocument"
        graph = nx.DiGraph()
        graph.add_node("root", __class__="StudyDocument", title="Graph lesson")
        graph.add_node(
            "person",
            __class__="Person",
            name="Ada",
            aliases=["A. Lovelace", "Ada"],
            description="Creator in this lesson.",
            properties=[{"key": "role", "value": "author"}],
            __provenance__={"match": "verbatim", "pages": [1]},
        )
        graph.add_node(
            "concept",
            __class__="Concept",
            name="GraphDB",
            aliases=[],
            properties=[],
            __provenance__={"match": "observed", "pages": [1], "approximate": True},
        )
        graph.add_edge("root", "person", label="CONTAINS_PERSON")
        graph.add_edge("person", "concept", label="CREATED")
        return SimpleNamespace(knowledge_graph=graph)

    processor = GraphProcessor(
        relation_inducer=induce_relations,
        pipeline_runner=run_fake_pipeline,
    )
    result = processor.extract(
        GraphExtractionRequest(
            content_hash=CONTENT_HASH,
            analysis_document=document.model_dump_json(by_alias=True),
        )
    )

    assert [node.name for node in result.nodes] == ["GraphDB", "Ada"]
    ada = next(node for node in result.nodes if node.name == "Ada")
    assert ada.aliases == ["A. Lovelace"]
    assert ada.properties == {"role": "author"}
    assert ada.provenance.page_numbers == [1]
    assert ada.provenance.match == "verbatim"
    assert len(result.edges) == 1
    assert result.edges[0].predicate == "CREATED"
    assert result.edges[0].label == "created"
    assert result.edges[0].source == ada.id


def test_docling_graph_runs_verified_template_against_stored_document(tmp_path: Path) -> None:
    """WHAT: Verifies the pinned Docling Graph pipeline accepts the generated template and stored
    DoclingDocument JSON together, without repeating PDF conversion or calling a live model.

    HOW:
    1. Builds and verifies a template containing the fixed node ontology and CREATED relation.
    2. Serializes a minimal DoclingDocument fixture to a temporary JSON file.
    3. Runs Docling Graph in API/direct mode with a static client double returning valid structured
       extraction data for Ada and GraphDB.
    4. Verifies the pipeline emits Person, Concept, and technical root nodes.
    5. Verifies its NetworkX output contains the CREATED edge later retained by the neutral adapter.
    """
    schema = ValidatedGraphSchema(
        relations=[_relation("CREATED", "person", "concept", "Ada created GraphDB")],
        examples={"person": ["Ada"], "place": [], "entity": [], "concept": ["GraphDB"]},
    )
    template, _source = build_verified_template(schema, "Graph lesson")
    document = DoclingDocument(name="Graph lesson")
    document.add_text(DocItemLabel.PARAGRAPH, "Ada created GraphDB.")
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
    assert [
        data["label"]
        for _, _, data in context.knowledge_graph.edges(data=True)
        if data["label"] == "CREATED"
    ] == ["CREATED"]


def test_graph_processor_maps_invalid_analysis_to_template_failure() -> None:
    """WHAT: Verifies that corrupt stored analysis is rejected through the stable graph-template
    failure contract before Docling Graph or a live language model can run.

    HOW:
    1. Creates a GraphProcessor with an inducer double that would fail the test if called.
    2. Sends syntactically valid JSON that is not a valid DoclingDocument.
    3. Captures the processor's safe GraphProcessingError.
    4. Verifies GRAPH_TEMPLATE_FAILED is returned and no provider or validation internals are
       exposed in the public message.
    """

    def unexpected_inducer(_markdown: str) -> list[RelationSchemaProposal]:
        """Fail if corrupt analysis reaches dynamic relation induction."""
        raise AssertionError("relation inducer must not run")

    processor = GraphProcessor(relation_inducer=unexpected_inducer)

    with pytest.raises(GraphProcessingError) as captured:
        processor.extract(
            GraphExtractionRequest(content_hash=CONTENT_HASH, analysis_document='{"bad": true}')
        )

    assert captured.value.code == "GRAPH_TEMPLATE_FAILED"
    assert captured.value.message == ("The document-specific graph schema could not be generated.")


def test_relation_windows_bound_each_model_input_without_losing_words() -> None:
    """WHAT: Verifies that relation induction bounds long model inputs at paragraph-aware windows
    while preserving every non-whitespace word in its original order.

    HOW:
    1. Builds three paragraphs whose combined length exceeds the small test window.
    2. Splits them with the same helper used before relation-schema model calls.
    3. Verifies multiple bounded fragments are produced.
    4. Rejoins their words and compares them with the original source words to prove content was
       neither omitted nor reordered at boundaries.
    """
    source = "First paragraph.\n\nSecond paragraph.\n\nThird paragraph."

    windows = split_relation_windows(source, max_chars=22)

    assert len(windows) == 3
    assert " ".join(" ".join(windows).split()) == " ".join(source.split())


def _relation(
    predicate: str,
    source_type: str,
    target_type: str,
    evidence: str,
) -> RelationProposal:
    """Create a concise relation proposal shared by deterministic tests."""
    return RelationProposal(
        predicate=predicate,
        label=predicate.lower(),
        source_type=source_type,
        target_type=target_type,
        description=f"the source {predicate.lower()} the target",
        evidence=evidence,
    )


class _StaticGraphClient:
    """Return one schema-valid extraction for the Docling Graph integration test."""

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
                    "created": [{"name": "GraphDB"}],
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
