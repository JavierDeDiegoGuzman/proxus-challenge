import { Effect, FileSystem, Layer, Path, Semaphore } from "effect";
import { MaterialRepository } from "../../domain/materials/material.ts";
import {
  MaterialDeletionError,
  MaterialDeletionService,
  type MaterialDeletionService as Service,
} from "../../domain/materials/material-deletion.ts";
import { TopicRepository } from "../../domain/topics/topic.ts";

interface DeletionPaths {
  readonly study: string;
  readonly recall: string;
  readonly practice: string;
  readonly explain: string;
  readonly dailyClose: string;
  readonly uploads: string;
}

export const FileMaterialDeletionService = {
  make: (
    paths: DeletionPaths,
  ): Effect.Effect<
    Service,
    never,
    FileSystem.FileSystem | Path.Path | MaterialRepository | TopicRepository
  > =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const materials = yield* MaterialRepository;
      const topics = yield* TopicRepository;
      const locks = new Map<string, Semaphore.Semaphore>();
      const lockFor = (id: string) =>
        locks.get(id) ??
        (() => {
          const lock = Semaphore.makeUnsafe(1);
          locks.set(id, lock);
          return lock;
        })();
      const fail = (reason: unknown) => new MaterialDeletionError({ reason });
      const topicFile = (directory: string, topicId: string) =>
        path.join(directory, `${encodeURIComponent(topicId)}.json`);
      const removeIfPresent = (target: string) =>
        fs.remove(target, { force: true }).pipe(Effect.mapError(fail));

      const removeUploadRecords = (materialId: string) =>
        Effect.gen(function* () {
          if (!(yield* fs.exists(paths.uploads).pipe(Effect.mapError(fail)))) return;
          const files = yield* fs.readDirectory(paths.uploads).pipe(Effect.mapError(fail));
          yield* Effect.forEach(
            files.filter((file) => file.endsWith(".json")),
            (file) =>
              Effect.gen(function* () {
                const recordPath = path.join(paths.uploads, file);
                const source = yield* fs.readFileString(recordPath).pipe(Effect.mapError(fail));
                const record = yield* Effect.try({
                  try: () => JSON.parse(source) as { readonly materialId?: unknown },
                  catch: fail,
                });
                if (record.materialId === materialId) yield* removeIfPresent(recordPath);
              }),
          );
        });

      return {
        remove: (materialId) =>
          lockFor(materialId).withPermit(
            Effect.gen(function* () {
              const material = yield* materials.get(materialId).pipe(Effect.mapError(fail));
              const related = (yield* topics.list().pipe(Effect.mapError(fail))).filter((topic) =>
                topic.sources.some((source) => source.materialId === material.id),
              );
              for (const topic of related) {
                yield* Effect.forEach(
                  [paths.study, paths.recall, paths.practice, paths.explain, paths.dailyClose],
                  (directory) => removeIfPresent(topicFile(directory, topic.id)),
                );
                yield* topics.remove(topic.id).pipe(Effect.mapError(fail));
              }
              yield* removeUploadRecords(material.id);
              yield* materials.remove(material.id).pipe(Effect.mapError(fail));
              return { materialId: material.id, topicIds: related.map((topic) => topic.id) };
            }),
          ),
      };
    }),
  layer: (paths: DeletionPaths) =>
    Layer.effect(MaterialDeletionService)(FileMaterialDeletionService.make(paths)),
};
