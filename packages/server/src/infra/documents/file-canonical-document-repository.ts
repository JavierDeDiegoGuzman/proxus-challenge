import {
  CanonicalDocument,
  type CanonicalDocument as CanonicalDocumentType
} from "@proxus/shared";
import { Effect, FileSystem, Layer, Path, Schema } from "effect";
import {
  CanonicalDocumentNotFound,
  CanonicalDocumentRepository,
  CanonicalDocumentSerializationError,
  CanonicalDocumentStorageError,
  type CanonicalDocumentRepository as CanonicalDocumentRepositoryType,
  type CanonicalDocumentRepositoryError
} from "../../domain/documents/canonical-document-repository.ts";

const CanonicalDocumentFromJson = Schema.fromJsonString(CanonicalDocument);

/** Creates the local JSON adapter for canonical documents in one database directory. */
export function makeFileCanonicalDocumentRepository(
  directory: string
): Effect.Effect<CanonicalDocumentRepositoryType, never, FileSystem.FileSystem | Path.Path> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    /** Resolves an opaque document reference to a safe file inside the configured directory. */
    const documentPath = (contentHash: string): string =>
      path.join(directory, `${encodeURIComponent(contentHash)}.json`);

    /** Maps filesystem failures without exposing storage-specific details to callers. */
    const storageError = (reason: unknown): CanonicalDocumentStorageError =>
      new CanonicalDocumentStorageError({ reason });

    /** Maps invalid serialized data to the repository's typed serialization failure. */
    const serializationError = (reason: unknown): CanonicalDocumentSerializationError =>
      new CanonicalDocumentSerializationError({ reason });

    /** Validates and writes one canonical document using its stable content hash. */
    const save = (
      document: CanonicalDocumentType
    ): Effect.Effect<void, CanonicalDocumentStorageError | CanonicalDocumentSerializationError> =>
      Effect.gen(function* () {
        const encoded = yield* Schema.encodeUnknownEffect(CanonicalDocument)(document).pipe(
          Effect.mapError(serializationError)
        );
        const json = JSON.stringify(encoded, null, 2);
        if (json === undefined) {
          return yield* new CanonicalDocumentSerializationError({
            reason: "Canonical document did not encode to JSON"
          });
        }

        yield* fs.makeDirectory(directory, { recursive: true }).pipe(Effect.mapError(storageError));
        yield* fs.writeFileString(documentPath(document.contentHash), `${json}\n`).pipe(
          Effect.mapError(storageError)
        );
      });

    /** Loads and schema-validates one canonical document by its stable content hash. */
    const get = (
      contentHash: string
    ): Effect.Effect<CanonicalDocumentType, CanonicalDocumentRepositoryError> =>
      Effect.gen(function* () {
        const filePath = documentPath(contentHash);
        const exists = yield* fs.exists(filePath).pipe(Effect.mapError(storageError));
        if (!exists) {
          return yield* new CanonicalDocumentNotFound({ contentHash });
        }

        const json = yield* fs.readFileString(filePath).pipe(Effect.mapError(storageError));
        return yield* Schema.decodeUnknownEffect(CanonicalDocumentFromJson)(json).pipe(
          Effect.mapError(serializationError)
        );
      });

    return { save, get };
  });
}

/** Creates the Effect Layer used to replace the repository contract with the local file adapter. */
const layer = (directory: string) => Layer.effect(
    CanonicalDocumentRepository,
    makeFileCanonicalDocumentRepository(directory)
  );

export const FileCanonicalDocumentRepository = { layer };
