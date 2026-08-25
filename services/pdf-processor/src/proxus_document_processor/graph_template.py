"""Build a verified Docling Graph template from a controlled graph schema."""

from __future__ import annotations

import re
import types
import unicodedata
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

from .models import GraphNodeType, RelationDefinition

_PREDICATE_PATTERN = re.compile(r"^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$")
_GENERIC_PREDICATE_TOKENS = {"ASSOCIATED", "CONNECTED", "RELATED"}
_MODEL_BY_NODE_TYPE: dict[GraphNodeType, str] = {
    "person": "Person",
    "place": "Place",
    "entity": "NamedEntity",
    "concept": "Concept",
}


class RelationProposal(BaseModel):
    """Represent one evidence-backed relationship proposed by the schema LLM."""

    model_config = ConfigDict(extra="forbid")

    predicate: str = Field(description="Stable ALL_CAPS verb phrase such as CREATED or REGULATES")
    label: str = Field(description="Short human-readable verb or action from the document")
    source_type: GraphNodeType
    target_type: GraphNodeType
    description: str = Field(description="Precise meaning of this relationship in the document")
    evidence: str = Field(description="Short verbatim quote proving the relationship exists")

    @field_validator("predicate")
    @classmethod
    def normalize_predicate(cls, value: str) -> str:
        """Normalize an LLM predicate to the stable graph identifier convention."""
        normalized = re.sub(r"[^A-Z0-9]+", "_", value.strip().upper()).strip("_")
        if not _PREDICATE_PATTERN.fullmatch(normalized):
            raise ValueError("predicate must be a non-empty ALL_CAPS identifier")
        return normalized


class RelationSchemaProposal(BaseModel):
    """Capture the only dynamic part of the graph schema plus source-derived examples."""

    model_config = ConfigDict(extra="forbid")

    person_examples: list[str] = Field(default_factory=list, max_length=5)
    place_examples: list[str] = Field(default_factory=list, max_length=5)
    entity_examples: list[str] = Field(default_factory=list, max_length=5)
    concept_examples: list[str] = Field(default_factory=list, max_length=5)
    relations: list[RelationProposal] = Field(default_factory=list, max_length=24)


class ValidatedGraphSchema(BaseModel):
    """Hold deterministic, source-grounded inputs for template generation."""

    relations: list[RelationProposal]
    examples: dict[GraphNodeType, list[str]]

    def relation_definitions(self) -> list[RelationDefinition]:
        """Project internal evidence-bearing proposals into the public graph contract."""
        return [
            RelationDefinition(
                predicate=relation.predicate,
                label=relation.label,
                source_type=relation.source_type,
                target_type=relation.target_type,
                description=relation.description,
            )
            for relation in self.relations
        ]


def validate_relation_schema(
    proposals: list[RelationSchemaProposal],
    source_text: str,
) -> ValidatedGraphSchema:
    """Reject ungrounded or generic proposals and merge repeated window results."""
    normalized_source = unicodedata.normalize("NFC", source_text)
    examples: dict[GraphNodeType, list[str]] = {
        "person": [],
        "place": [],
        "entity": [],
        "concept": [],
    }
    relations: list[RelationProposal] = []
    relation_keys: set[tuple[str, GraphNodeType, GraphNodeType]] = set()

    for proposal in proposals:
        proposed_examples = {
            "person": proposal.person_examples,
            "place": proposal.place_examples,
            "entity": proposal.entity_examples,
            "concept": proposal.concept_examples,
        }
        for node_type, values in proposed_examples.items():
            for value in values:
                candidate = value.strip()
                if (
                    candidate
                    and unicodedata.normalize("NFC", candidate) in normalized_source
                    and candidate not in examples[node_type]
                    and len(examples[node_type]) < 5
                ):
                    examples[node_type].append(candidate)

        for relation in proposal.relations:
            key = (relation.predicate, relation.source_type, relation.target_type)
            evidence = unicodedata.normalize("NFC", relation.evidence.strip())
            if (
                _is_generic_predicate(relation.predicate)
                or not relation.label.strip()
                or not relation.description.strip()
                or not evidence
                or evidence not in normalized_source
                or key in relation_keys
            ):
                continue
            relation_keys.add(key)
            relations.append(relation)

    return ValidatedGraphSchema(relations=relations, examples=examples)


def _is_generic_predicate(predicate: str) -> bool:
    """Reject relationship labels that encode only vague association or proximity."""
    return bool(set(predicate.split("_")) & _GENERIC_PREDICATE_TOKENS)


def build_verified_template(
    schema: ValidatedGraphSchema,
    document_example: str,
) -> tuple[type[BaseModel], str]:
    """Render, verify, and load a deterministic template with fixed entity classes."""
    draft = _build_template_spec(schema, document_example)
    repaired, _report = repair_draft(draft.model_dump(mode="json"), strict=False)
    source = render_template(repaired)
    verification = verify_template_source(source, root_class="StudyDocument", spec=repaired)
    if not verification.passed:
        raise ValueError(f"Template verification failed: {verification.model_dump_json()}")
    return _load_template(source), source


def _build_template_spec(
    schema: ValidatedGraphSchema,
    document_example: str,
) -> TemplateSpec:
    """Compose the fixed node ontology and append only validated dynamic edges."""
    node_models = [
        _node_model(node_type, schema.examples[node_type])
        for node_type in ("person", "place", "entity", "concept")
    ]
    models_by_name = {model.name: model for model in node_models}
    used_fields: dict[str, set[str]] = {
        model.name: {field.name for field in model.fields} for model in node_models
    }

    for relation in schema.relations:
        source_model = _MODEL_BY_NODE_TYPE[relation.source_type]
        target_model = _MODEL_BY_NODE_TYPE[relation.target_type]
        field_name = _unique_edge_field(relation.predicate.lower(), used_fields[source_model])
        models_by_name[source_model].fields.append(
            FieldSpec(
                name=field_name,
                type=target_model,
                is_list=True,
                description=(
                    f"Look for targets that {relation.description.rstrip('.').lower()}. "
                    "Reference only entities already evidenced by the document."
                ),
                role="edge",
                edge_label=relation.predicate,
                reference=True,
                evidence=[relation.evidence],
            )
        )

    root = ModelSpec(
        name="StudyDocument",
        kind="root",
        docstring=(
            "The single study document. It contains only semantically important people, places, "
            "named entities, and domain-specific concepts found in the source."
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
            "Study-oriented knowledge graph with a fixed four-class node ontology and "
            "document-specific, evidence-backed relationships."
        ),
        models=[_property_model(), *node_models, root],
        needs_root_list_dedup=["people", "places", "entities", "concepts"],
        generator={"name": "proxus-controlled-template", "version": 1},
    )


def _property_model() -> ModelSpec:
    """Create the embedded key/value component used for dynamic node characteristics."""
    return ModelSpec(
        name="NodeProperty",
        kind="component",
        docstring=(
            "One explicit characteristic of a node, such as a role, date, identifier, category, "
            "or defining rule. It is not a relationship to another graph node."
        ),
        fields=[
            FieldSpec(
                name="key",
                description="Use a concise characteristic name stated or directly implied.",
            ),
            FieldSpec(
                name="value",
                description="Copy the characteristic value concisely and faithfully.",
            ),
        ],
        provenance="user",
    )


def _node_model(node_type: GraphNodeType, examples: list[str]) -> ModelSpec:
    """Create one controlled entity class with shared study-oriented properties."""
    model_name = _MODEL_BY_NODE_TYPE[node_type]
    definitions = {
        "person": "A specifically named natural person. It is not an organization or role name.",
        "place": (
            "A specifically named physical or administrative location. It is not an organization."
        ),
        "entity": (
            "A specifically named organization, institution, product, law, standard, system, or "
            "other proper entity. It is not a person, place, or abstract concept."
        ),
        "concept": (
            "A domain-specific idea, method, doctrine, technology, or technical term carrying "
            "meaning needed to study the document. It is not a generic common noun."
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
                description="Copy the canonical name or term verbatim from the document.",
                examples=examples,
            ),
            FieldSpec(
                name="aliases",
                is_list=True,
                description="Collect only explicit alternative names used in the document.",
                normalizer="string_list",
            ),
            FieldSpec(
                name="description",
                description="Summarize why this node matters in this document in one sentence.",
            ),
            FieldSpec(
                name="properties",
                type="NodeProperty",
                is_list=True,
                description=(
                    "Extract the node's main explicit characteristics as key/value pairs; omit "
                    "facts that instead connect it to another node."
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
        description="Collect only high-value instances needed to understand or study the source.",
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


def _unique_edge_field(candidate: str, used: set[str]) -> str:
    """Return a deterministic field name when predicates repeat on one source class."""
    field_name = candidate if candidate not in used else f"relation_{candidate}"
    suffix = 2
    while field_name in used:
        field_name = f"relation_{candidate}_{suffix}"
        suffix += 1
    used.add(field_name)
    return field_name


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
