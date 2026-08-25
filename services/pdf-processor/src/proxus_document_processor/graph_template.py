"""Build a verified fixed-node template and typed study relationships."""

from __future__ import annotations

import re
import types
from typing import Any, Literal

from docling_graph.templategen import (
    FieldSpec,
    ModelSpec,
    TemplateSpec,
    render_template,
    repair_draft,
    verify_template_source,
)
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .models import GraphNodeType

_PREDICATE_PATTERN = re.compile(r"^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$")
_MODEL_BY_NODE_TYPE: dict[GraphNodeType, str] = {
    "person": "Person",
    "place": "Place",
    "entity": "NamedEntity",
    "concept": "Concept",
}


class GraphRelationshipProposal(BaseModel):
    """Represent one meaningful directed connection between two extracted nodes."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    source_id: str = Field(min_length=1, description="Exact source node ID from the catalog")
    target_id: str = Field(min_length=1, description="Exact target node ID from the catalog")
    predicate: str = Field(description="Stable ALL_CAPS verb phrase such as USES or PART_OF")
    label: str = Field(min_length=1, description="Short human-readable verb or action")
    description: str = Field(
        min_length=1,
        description="Concise pedagogical explanation of this relationship",
    )

    @field_validator("predicate")
    @classmethod
    def normalize_predicate(cls, value: str) -> str:
        """Normalize a proposed predicate to the stable graph identifier convention."""
        normalized = re.sub(r"[^A-Z0-9]+", "_", value.strip().upper()).strip("_")
        if not _PREDICATE_PATTERN.fullmatch(normalized):
            raise ValueError("predicate must be a non-empty ALL_CAPS identifier")
        return normalized


class GraphRelationshipSet(BaseModel):
    """Hold a complete or corrective set of relationships for known graph nodes."""

    model_config = ConfigDict(extra="forbid")

    relationships: list[GraphRelationshipProposal]


def build_verified_template(document_example: str) -> tuple[type[BaseModel], str]:
    """Render, verify, and load the fixed comprehensive study-node template."""
    draft = _build_template_spec(document_example)
    repaired, _report = repair_draft(draft.model_dump(mode="json"), strict=False)
    source = render_template(repaired)
    verification = verify_template_source(source, root_class="StudyDocument", spec=repaired)
    if not verification.passed:
        raise ValueError(f"Template verification failed: {verification.model_dump_json()}")
    return _load_template(source), source


def _build_template_spec(document_example: str) -> TemplateSpec:
    """Compose a fixed flat ontology that prioritizes comprehensive study coverage."""
    node_models = [_node_model(node_type) for node_type in _MODEL_BY_NODE_TYPE]
    root = ModelSpec(
        name="StudyDocument",
        kind="root",
        docstring=(
            "The single study document. It contains every distinct person, place, named entity, "
            "and domain concept that helps a student understand, recall, or connect its content."
        ),
        identity_fields=["title"],
        fields=[
            FieldSpec(
                name="title",
                role="identity",
                description="Use the main document title verbatim, or its filename when absent.",
                examples=[document_example] if document_example else [],
            ),
            _root_edge("people", "Person", "CONTAINS_PERSON"),
            _root_edge("places", "Place", "CONTAINS_PLACE"),
            _root_edge("entities", "NamedEntity", "CONTAINS_ENTITY"),
            _root_edge("concepts", "Concept", "CONTAINS_CONCEPT"),
        ],
        provenance="user",
    )

    return TemplateSpec(
        root="StudyDocument",
        module_docstring=(
            "Comprehensive study-node catalog with a fixed four-class ontology. Relationships "
            "are synthesized separately after every node is known."
        ),
        models=[_property_model(), *node_models, root],
        needs_root_list_dedup=["people", "places", "entities", "concepts"],
        generator={"name": "proxus-study-nodes", "version": 2},
    )


def _property_model() -> ModelSpec:
    """Create the embedded key/value component for non-duplicated study characteristics."""
    return ModelSpec(
        name="NodeProperty",
        kind="component",
        docstring=(
            "One concise study-relevant characteristic of a node. It may be directly stated or "
            "reasonably inferred from the document, but must not duplicate another property."
        ),
        fields=[
            FieldSpec(
                name="key",
                description=(
                    "Use one short canonical characteristic name; never repeat or paraphrase an "
                    "existing key for the same node."
                ),
            ),
            FieldSpec(
                name="value",
                description=(
                    "Give a concise useful value consistent with the document; pedagogical "
                    "inference is allowed."
                ),
            ),
        ],
        provenance="user",
    )


def _node_model(node_type: GraphNodeType) -> ModelSpec:
    """Create one exhaustive fixed entity class with shared study-oriented properties."""
    model_name = _MODEL_BY_NODE_TYPE[node_type]
    definitions = {
        "person": (
            "Every specifically named natural person useful for studying the document, including "
            "authors, researchers, historical figures, and other actors. Never use roles as names."
        ),
        "place": (
            "Every specifically named physical or administrative location useful for studying "
            "the document. Organizations and institutions are not places."
        ),
        "entity": (
            "Every named organization, institution, product, law, standard, system, project, or "
            "technology useful for studying the document. People, places, and abstract ideas are "
            "not named entities."
        ),
        "concept": (
            "Every distinct study-relevant idea, method, doctrine, process, capability, task, "
            "outcome, field, or technical term. Extract concepts needed to explain relationships, "
            "not only headline topics."
        ),
    }
    return ModelSpec(
        name=model_name,
        kind="entity",
        docstring=definitions[node_type],
        identity_fields=["name"],
        canonical_home=f"StudyDocument.{_root_field(node_type)}",
        fields=[
            FieldSpec(
                name="name",
                role="identity",
                description="Use one concise canonical name or term present in the document.",
            ),
            FieldSpec(
                name="aliases",
                is_list=True,
                description="Collect explicit alternative names without repeating the main name.",
                normalizer="string_list",
            ),
            FieldSpec(
                name="description",
                description=(
                    "Explain in one concise sentence why this node matters for studying the "
                    "document; reasonable pedagogical inference is allowed."
                ),
            ),
            FieldSpec(
                name="properties",
                type="NodeProperty",
                is_list=True,
                description=(
                    "Collect useful characteristics as unique key/value pairs. Prefer study value "
                    "and concise inference; do not encode relationships to other nodes here."
                ),
            ),
        ],
        provenance="user",
    )


def _root_edge(name: str, target: str, label: str) -> FieldSpec:
    """Create one canonical root collection for a fixed node class."""
    return FieldSpec(
        name=name,
        type=target,
        is_list=True,
        description=(
            "Collect every distinct instance that helps explain, remember, compare, or connect "
            "the document's subject matter."
        ),
        role="edge",
        edge_label=label,
    )


def _root_field(node_type: GraphNodeType) -> Literal["people", "places", "entities", "concepts"]:
    """Map a node type to its canonical root collection."""
    return {
        "person": "people",
        "place": "places",
        "entity": "entities",
        "concept": "concepts",
    }[node_type]


def _load_template(source: str) -> type[BaseModel]:
    """Load code emitted by TemplateGen only after its full verifier has passed."""
    module = types.ModuleType("proxus_generated_graph_template")
    # The source is deterministic TemplateGen output and has passed all verifier gates.
    exec(compile(source, "<proxus-graph-template>", "exec"), module.__dict__)
    template: Any = module.StudyDocument
    if not isinstance(template, type) or not issubclass(template, BaseModel):
        raise ValueError("Verified template did not expose StudyDocument")
    # Dense extraction validates entity classes independently, so resolve every generated model
    # against the local module namespace without exposing concurrent templates through sys.modules.
    for value in module.__dict__.values():
        if (
            isinstance(value, type)
            and issubclass(value, BaseModel)
            and value.__module__ == module.__name__
        ):
            value.model_rebuild(_types_namespace=module.__dict__)
    return template
