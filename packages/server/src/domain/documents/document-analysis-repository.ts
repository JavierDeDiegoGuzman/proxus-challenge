import { Context, Data, Effect } from "effect";

export class DocumentAnalysisNotFound extends Data.TaggedError("DocumentAnalysisNotFound")<{
  readonly contentHash: string;
}> {}

export class DocumentAnalysisStorageError extends Data.TaggedError("DocumentAnalysisStorageError")<{
  readonly reason: unknown;
}> {}

export class DocumentAnalysisSerializationError extends Data.TaggedError("DocumentAnalysisSerializationError")<{
  readonly reason: unknown;
}> {}

export type DocumentAnalysisRepositoryError =
  | DocumentAnalysisNotFound
  | DocumentAnalysisStorageError
  | DocumentAnalysisSerializationError;

export interface DocumentAnalysisRepository {
  readonly save: (
    contentHash: string,
    serializedDocument: string
  ) => Effect.Effect<void, DocumentAnalysisStorageError | DocumentAnalysisSerializationError>;
  readonly get: (
    contentHash: string
  ) => Effect.Effect<string, DocumentAnalysisRepositoryError>;
}

export const DocumentAnalysisRepository = Context.Service<DocumentAnalysisRepository>(
  "@proxus/server/documents/DocumentAnalysisRepository"
);
