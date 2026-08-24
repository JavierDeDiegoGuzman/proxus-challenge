import type { KnowledgeGraph } from "@proxus/shared";
import { Context, Data, Effect } from "effect";

export class KnowledgeGraphNotFound extends Data.TaggedError("KnowledgeGraphNotFound")<{
  readonly contentHash: string;
}> {}

export class KnowledgeGraphStorageError extends Data.TaggedError("KnowledgeGraphStorageError")<{
  readonly reason: unknown;
}> {}

export class KnowledgeGraphSerializationError extends Data.TaggedError(
  "KnowledgeGraphSerializationError"
)<{
  readonly reason: unknown;
}> {}

export type KnowledgeGraphRepositoryError =
  | KnowledgeGraphNotFound
  | KnowledgeGraphStorageError
  | KnowledgeGraphSerializationError;

export interface KnowledgeGraphRepository {
  readonly save: (
    graph: KnowledgeGraph
  ) => Effect.Effect<void, KnowledgeGraphStorageError | KnowledgeGraphSerializationError>;
  readonly get: (
    contentHash: string
  ) => Effect.Effect<KnowledgeGraph, KnowledgeGraphRepositoryError>;
}

export const KnowledgeGraphRepository = Context.Service<KnowledgeGraphRepository>(
  "@proxus/server/documents/KnowledgeGraphRepository"
);
