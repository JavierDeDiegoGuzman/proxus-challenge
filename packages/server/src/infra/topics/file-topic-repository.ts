import { Effect, FileSystem, Layer, Path, Schema, Semaphore } from "effect";
import type { StudyTopic } from "@proxus/shared";
import {
  StoredTopic,
  TopicNotFound,
  TopicPreparationConflict,
  TopicRepository,
  TopicRepositorySerializationError,
  TopicRepositoryStorageError,
  preparationSignature,
  type PreparedTopicRequest,
  type TopicRepository as TopicRepositoryType,
  type TopicRepositoryError,
} from "../../domain/topics/topic.ts";

const StoredTopicFromJson = Schema.fromJsonString(StoredTopic);

export const FileTopicRepository = {
  make: (
    directory: string,
  ): Effect.Effect<TopicRepositoryType, never, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const locks = new Map<string, Semaphore.Semaphore>();

      const mapStorageError = (reason: unknown) => new TopicRepositoryStorageError({ reason });
      const mapSerializationError = (reason: unknown) =>
        new TopicRepositorySerializationError({ reason });
      const topicPath = (id: string) => path.join(directory, `${encodeURIComponent(id)}.json`);
      const lockFor = (key: string) => {
        const current = locks.get(key);
        if (current !== undefined) return current;
        const created = Semaphore.makeUnsafe(1);
        locks.set(key, created);
        return created;
      };

      const ensureDirectory = () =>
        fs.makeDirectory(directory, { recursive: true }).pipe(Effect.mapError(mapStorageError));

      const listFiles = () =>
        Effect.gen(function* () {
          const exists = yield* fs.exists(directory).pipe(Effect.mapError(mapStorageError));
          if (!exists) return [] as readonly string[];
          return yield* fs.readDirectory(directory).pipe(Effect.mapError(mapStorageError));
        });

      const readRecord = (id: string): Effect.Effect<StoredTopic, TopicRepositoryError> =>
        Effect.gen(function* () {
          const file = topicPath(id);
          const exists = yield* fs.exists(file).pipe(Effect.mapError(mapStorageError));
          if (!exists) return yield* new TopicNotFound({ topicId: id });
          const json = yield* fs.readFileString(file).pipe(Effect.mapError(mapStorageError));
          return yield* Schema.decodeUnknownEffect(StoredTopicFromJson)(json).pipe(
            Effect.mapError(mapSerializationError),
          );
        });

      const listRecords = (): Effect.Effect<readonly StoredTopic[], TopicRepositoryError> =>
        Effect.gen(function* () {
          const files = yield* listFiles();
          return yield* Effect.all(
            files
              .filter((file) => file.endsWith(".json"))
              .sort()
              .map((file) => readRecord(decodeURIComponent(file.replace(/\.json$/, "")))),
          );
        });

      const writeAtomically = (record: StoredTopic): Effect.Effect<void, TopicRepositoryError> =>
        Effect.gen(function* () {
          const encoded = yield* Schema.encodeUnknownEffect(StoredTopic)(record).pipe(
            Effect.mapError(mapSerializationError),
          );
          const json = JSON.stringify(encoded, null, 2);
          if (json === undefined) {
            return yield* new TopicRepositorySerializationError({
              reason: "Topic did not encode to JSON",
            });
          }
          yield* ensureDirectory();
          const temporary = path.join(
            directory,
            `.${encodeURIComponent(record.topic.id)}.${crypto.randomUUID()}.tmp`,
          );
          yield* fs
            .writeFileString(temporary, `${json}\n`)
            .pipe(
              Effect.andThen(fs.rename(temporary, topicPath(record.topic.id))),
              Effect.mapError(mapStorageError),
              Effect.ensuring(fs.remove(temporary, { force: true }).pipe(Effect.ignore)),
            );
        });

      const prepare = (request: PreparedTopicRequest) =>
        lockFor(request.requestId).withPermit(
          Effect.gen(function* () {
            const signature = preparationSignature(request);
            const existing = (yield* listRecords()).find(
              (record) => record.requestId === request.requestId,
            );
            if (existing !== undefined) {
              if (existing.signature !== signature) {
                return yield* new TopicPreparationConflict({ requestId: request.requestId });
              }
              return { topic: existing.topic, created: false } as const;
            }

            const topic: StudyTopic = {
              schemaVersion: 1 as const,
              revision: 1,
              id: crypto.randomUUID(),
              title: request.title,
              createdAt: request.now,
              updatedAt: request.now,
              sources: [request.source],
            };
            yield* writeAtomically({
              storageVersion: 1,
              requestId: request.requestId,
              signature,
              topic,
            });
            return { topic, created: true } as const;
          }),
        );

      return {
        prepare,
        get: (id) => readRecord(id).pipe(Effect.map((record) => record.topic)),
        list: () =>
          listRecords().pipe(
            Effect.map((records) =>
              records
                .map((record) => record.topic)
                .sort(
                  (left, right) =>
                    left.sources[0].uploadedAt.localeCompare(right.sources[0].uploadedAt) ||
                    left.createdAt.localeCompare(right.createdAt) ||
                    left.id.localeCompare(right.id),
                ),
            ),
          ),
        remove: (id) =>
          lockFor(id).withPermit(
            Effect.gen(function* () {
              yield* readRecord(id);
              yield* fs
                .remove(topicPath(id), { force: true })
                .pipe(Effect.mapError(mapStorageError));
            }),
          ),
      };
    }),
  layer: (directory: string) => Layer.effect(TopicRepository)(FileTopicRepository.make(directory)),
};
