import { Effect, FileSystem, Layer, Path, Schema, Semaphore } from "effect";
import {
  RecallRepository,
  RecallRevisionConflict,
  RecallStorageError,
  StoredRecall,
  type RecallError,
  type RecallRepository as Repo,
  type StoredRecall as Stored,
} from "../../domain/recall/recall.ts";
const Json = Schema.fromJsonString(StoredRecall);
const empty = (topicId: string): Stored => ({
  storageVersion: 1,
  revision: 1,
  topicId,
  activeBlockId: null,
  attempts: [],
});
export const FileRecallRepository = {
  make: (directory: string): Effect.Effect<Repo, never, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem,
        path = yield* Path.Path,
        locks = new Map<string, Semaphore.Semaphore>();
      const lock = (id: string) =>
        locks.get(id) ??
        (() => {
          const x = Semaphore.makeUnsafe(1);
          locks.set(id, x);
          return x;
        })();
      const fail = (reason: unknown) => new RecallStorageError({ reason });
      const file = (id: string) => path.join(directory, `${encodeURIComponent(id)}.json`);
      const read = (id: string): Effect.Effect<Stored, RecallError> =>
        Effect.gen(function* () {
          if (!(yield* fs.exists(file(id)).pipe(Effect.mapError(fail)))) return empty(id);
          return yield* Schema.decodeUnknownEffect(Json)(
            yield* fs.readFileString(file(id)).pipe(Effect.mapError(fail)),
          ).pipe(Effect.mapError(fail));
        });
      const write = (x: Stored) =>
        Effect.gen(function* () {
          yield* fs.makeDirectory(directory, { recursive: true }).pipe(Effect.mapError(fail));
          const temp = path.join(directory, `.${crypto.randomUUID()}.tmp`);
          const encoded = yield* Schema.encodeUnknownEffect(StoredRecall)(x).pipe(
            Effect.mapError(fail),
          );
          yield* fs
            .writeFileString(temp, JSON.stringify(encoded, null, 2))
            .pipe(
              Effect.andThen(fs.rename(temp, file(x.topicId))),
              Effect.mapError(fail),
              Effect.ensuring(fs.remove(temp, { force: true }).pipe(Effect.ignore)),
            );
        });
      return {
        get: (id) => lock(id).withPermit(read(id)),
        save: (id, attempt, expected) =>
          lock(id).withPermit(
            Effect.gen(function* () {
              const current = yield* read(id);
              if (current.attempts.some((a) => a.requestId === attempt.requestId)) return current;
              if (current.revision !== expected)
                return yield* new RecallRevisionConflict({ expected, actual: current.revision });
              const next = {
                ...current,
                revision: current.revision + 1,
                activeBlockId: attempt.blockId,
                attempts: [...current.attempts, attempt],
              };
              yield* write(next);
              return next;
            }),
          ),
      };
    }),
  layer: (directory: string) =>
    Layer.effect(RecallRepository)(FileRecallRepository.make(directory)),
};
