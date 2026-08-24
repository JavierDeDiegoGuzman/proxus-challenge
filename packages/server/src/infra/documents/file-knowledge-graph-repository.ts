import {
  KnowledgeGraph,
  type KnowledgeGraph as KnowledgeGraphType
} from "@proxus/shared";
import { Effect, FileSystem, Layer, Path, Schema } from "effect";
import {
  KnowledgeGraphNotFound,
  KnowledgeGraphRepository,
  KnowledgeGraphSerializationError,
  KnowledgeGraphStorageError,
  type KnowledgeGraphRepository as KnowledgeGraphRepositoryType,
  type KnowledgeGraphRepositoryError
} from "../../domain/documents/knowledge-graph-repository.ts";

const KnowledgeGraphFromJson = Schema.fromJsonString(KnowledgeGraph);

/** Creates the local JSON adapter for application-owned knowledge graphs. */
export function makeFileKnowledgeGraphRepository(
  directory: string
): Effect.Effect<KnowledgeGraphRepositoryType, never, FileSystem.FileSystem | Path.Path> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    /** Resolves one opaque document reference to its graph file. */
    const graphPath = (contentHash: string): string =>
      path.join(directory, `${encodeURIComponent(contentHash)}.json`);

    /** Maps filesystem failures to the graph repository boundary. */
    const storageError = (reason: unknown): KnowledgeGraphStorageError =>
      new KnowledgeGraphStorageError({ reason });

    /** Maps invalid graph data to a typed serialization failure. */
    const serializationError = (reason: unknown): KnowledgeGraphSerializationError =>
      new KnowledgeGraphSerializationError({ reason });

    /** Validates and stores one complete graph by its source document hash. */
    const save = (
      graph: KnowledgeGraphType
    ): Effect.Effect<void, KnowledgeGraphStorageError | KnowledgeGraphSerializationError> =>
      Effect.gen(function* () {
        const encoded = yield* Schema.encodeUnknownEffect(KnowledgeGraph)(graph).pipe(
          Effect.mapError(serializationError)
        );
        const json = JSON.stringify(encoded, null, 2);
        if (json === undefined) {
          return yield* new KnowledgeGraphSerializationError({
            reason: "Knowledge graph did not encode to JSON"
          });
        }

        yield* fs.makeDirectory(directory, { recursive: true }).pipe(Effect.mapError(storageError));
        yield* fs.writeFileString(graphPath(graph.contentHash), `${json}\n`).pipe(
          Effect.mapError(storageError)
        );
      });

    /** Loads and validates one stored graph by document hash. */
    const get = (
      contentHash: string
    ): Effect.Effect<KnowledgeGraphType, KnowledgeGraphRepositoryError> =>
      Effect.gen(function* () {
        const filePath = graphPath(contentHash);
        const exists = yield* fs.exists(filePath).pipe(Effect.mapError(storageError));
        if (!exists) {
          return yield* new KnowledgeGraphNotFound({ contentHash });
        }

        const json = yield* fs.readFileString(filePath).pipe(Effect.mapError(storageError));
        return yield* Schema.decodeUnknownEffect(KnowledgeGraphFromJson)(json).pipe(
          Effect.mapError(serializationError)
        );
      });

    return { save, get };
  });
}

/** Creates the Effect Layer for the local knowledge-graph adapter. */
const layer = (directory: string) => Layer.effect(
  KnowledgeGraphRepository,
  makeFileKnowledgeGraphRepository(directory)
);

export const FileKnowledgeGraphRepository = { layer };
