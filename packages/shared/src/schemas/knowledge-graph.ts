import { Schema } from "effect";

export const KnowledgeGraphNodeType = Schema.Union([
  Schema.Literal("person"),
  Schema.Literal("place"),
  Schema.Literal("entity"),
  Schema.Literal("concept")
]);
export type KnowledgeGraphNodeType = typeof KnowledgeGraphNodeType.Type;

export const KnowledgeGraphProvenance = Schema.Struct({
  pageNumbers: Schema.Array(Schema.Int),
  match: Schema.Union([
    Schema.Literal("verbatim"),
    Schema.Literal("approximate"),
    Schema.Literal("unresolved")
  ])
});
export type KnowledgeGraphProvenance = typeof KnowledgeGraphProvenance.Type;

export const KnowledgeGraphNode = Schema.Struct({
  id: Schema.String,
  type: KnowledgeGraphNodeType,
  name: Schema.String,
  aliases: Schema.Array(Schema.String),
  description: Schema.NullOr(Schema.String),
  properties: Schema.Record(Schema.String, Schema.String),
  provenance: KnowledgeGraphProvenance
});
export type KnowledgeGraphNode = typeof KnowledgeGraphNode.Type;

export const KnowledgeGraphEdge = Schema.Struct({
  id: Schema.String,
  source: Schema.String,
  target: Schema.String,
  predicate: Schema.String,
  label: Schema.String
});
export type KnowledgeGraphEdge = typeof KnowledgeGraphEdge.Type;

export const KnowledgeGraphRelation = Schema.Struct({
  predicate: Schema.String,
  label: Schema.String,
  sourceType: KnowledgeGraphNodeType,
  targetType: KnowledgeGraphNodeType,
  description: Schema.String
});
export type KnowledgeGraphRelation = typeof KnowledgeGraphRelation.Type;

export const KnowledgeGraph = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  generationVersion: Schema.Literal(1),
  contentHash: Schema.String,
  relations: Schema.Array(KnowledgeGraphRelation),
  nodes: Schema.Array(KnowledgeGraphNode),
  edges: Schema.Array(KnowledgeGraphEdge)
});
export type KnowledgeGraph = typeof KnowledgeGraph.Type;

export const KnowledgeGraphStatus = Schema.Union([
  Schema.Struct({ status: Schema.Literal("pending") }),
  Schema.Struct({ status: Schema.Literal("running") }),
  Schema.Struct({
    status: Schema.Literal("ready"),
    graph: KnowledgeGraph
  }),
  Schema.Struct({
    status: Schema.Literal("failed"),
    message: Schema.String
  })
]);
export type KnowledgeGraphStatus = typeof KnowledgeGraphStatus.Type;
