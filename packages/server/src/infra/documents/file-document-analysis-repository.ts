import { Effect, FileSystem, Layer, Path, Schema } from "effect";
import {
  DocumentAnalysisNotFound,
  DocumentAnalysisRepository,
  DocumentAnalysisSerializationError,
  DocumentAnalysisStorageError,
  type DocumentAnalysisRepository as DocumentAnalysisRepositoryType,
  type DocumentAnalysisRepositoryError
} from "../../domain/documents/document-analysis-repository.ts";

const JsonDocument = Schema.fromJsonString(Schema.Unknown);

/** Creates the local adapter for opaque, JSON-validated document analysis sources. */
export function makeFileDocumentAnalysisRepository(
  directory: string
): Effect.Effect<DocumentAnalysisRepositoryType, never, FileSystem.FileSystem | Path.Path> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    /** Resolves an opaque content hash to one safe analysis file. */
    const analysisPath = (contentHash: string): string =>
      path.join(directory, `${encodeURIComponent(contentHash)}.json`);

    /** Maps filesystem failures without exposing infrastructure details. */
    const storageError = (reason: unknown): DocumentAnalysisStorageError =>
      new DocumentAnalysisStorageError({ reason });

    /** Maps malformed JSON to the repository's typed serialization failure. */
    const serializationError = (reason: unknown): DocumentAnalysisSerializationError =>
      new DocumentAnalysisSerializationError({ reason });

    /** Validates and stores one serialized analysis document by content hash. */
    const save = (
      contentHash: string,
      serializedDocument: string
    ): Effect.Effect<void, DocumentAnalysisStorageError | DocumentAnalysisSerializationError> =>
      Schema.decodeUnknownEffect(JsonDocument)(serializedDocument).pipe(
        Effect.mapError(serializationError),
        Effect.flatMap(() => fs.makeDirectory(directory, { recursive: true }).pipe(
          Effect.mapError(storageError)
        )),
        Effect.flatMap(() => fs.writeFileString(
          analysisPath(contentHash),
          `${serializedDocument}\n`
        ).pipe(Effect.mapError(storageError)))
      );

    /** Loads one stored analysis document and rejects malformed persisted JSON. */
    const get = (
      contentHash: string
    ): Effect.Effect<string, DocumentAnalysisRepositoryError> => Effect.gen(function* () {
      const filePath = analysisPath(contentHash);
      const exists = yield* fs.exists(filePath).pipe(Effect.mapError(storageError));
      if (!exists) {
        return yield* new DocumentAnalysisNotFound({ contentHash });
      }

      const serializedDocument = yield* fs.readFileString(filePath).pipe(
        Effect.mapError(storageError)
      );
      yield* Schema.decodeUnknownEffect(JsonDocument)(serializedDocument).pipe(
        Effect.mapError(serializationError)
      );
      return serializedDocument;
    });

    return { save, get };
  });
}

/** Creates the Effect Layer for the local document-analysis adapter. */
const layer = (directory: string) => Layer.effect(
  DocumentAnalysisRepository,
  makeFileDocumentAnalysisRepository(directory)
);

export const FileDocumentAnalysisRepository = { layer };
