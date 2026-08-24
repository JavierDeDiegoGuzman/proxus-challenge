import type { CanonicalDocument } from "@proxus/shared";
import { Context, Data, Effect } from "effect";

export class CanonicalDocumentNotFound extends Data.TaggedError("CanonicalDocumentNotFound")<{
  readonly contentHash: string;
}> {}

export class CanonicalDocumentStorageError extends Data.TaggedError("CanonicalDocumentStorageError")<{
  readonly reason: unknown;
}> {}

export class CanonicalDocumentSerializationError extends Data.TaggedError("CanonicalDocumentSerializationError")<{
  readonly reason: unknown;
}> {}

export type CanonicalDocumentRepositoryError =
  | CanonicalDocumentNotFound
  | CanonicalDocumentStorageError
  | CanonicalDocumentSerializationError;

export interface CanonicalDocumentRepository {
  readonly save: (
    document: CanonicalDocument
  ) => Effect.Effect<void, CanonicalDocumentStorageError | CanonicalDocumentSerializationError>;
  readonly get: (
    contentHash: string
  ) => Effect.Effect<CanonicalDocument, CanonicalDocumentRepositoryError>;
}

export const CanonicalDocumentRepository = Context.Service<CanonicalDocumentRepository>(
  "@proxus/server/documents/CanonicalDocumentRepository"
);
