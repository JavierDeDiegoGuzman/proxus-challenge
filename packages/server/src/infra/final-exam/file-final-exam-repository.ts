import { Effect, FileSystem, Layer, Path, Schema, Semaphore } from "effect";
import {
  FinalExamError,
  FinalExamRepository,
  Stored,
  type StoredFinalExam,
} from "../../domain/final-exam/final-exam.ts";
const Json = Schema.fromJsonString(Stored);
export const FileFinalExamRepository = {
  layer: (directory: string) =>
    Layer.effect(FinalExamRepository)(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const lock = Semaphore.makeUnsafe(1);
        const fail = (reason: unknown) => new FinalExamError({ message: String(reason) });
        const file = (id: string) => path.join(directory, `${id}.json`);
        const read = (id: string) =>
          fs.readFileString(file(id)).pipe(
            Effect.mapError(fail),
            Effect.flatMap((raw) =>
              Schema.decodeUnknownEffect(Json)(raw).pipe(Effect.mapError(fail)),
            ),
          );
        const write = (value: StoredFinalExam) =>
          Effect.gen(function* () {
            yield* fs.makeDirectory(directory, { recursive: true }).pipe(Effect.mapError(fail));
            const temp = path.join(directory, `.${value.id}.${crypto.randomUUID()}.tmp`);
            const encoded = yield* Schema.encodeUnknownEffect(Stored)(value).pipe(
              Effect.mapError(fail),
            );
            yield* fs
              .writeFileString(temp, JSON.stringify(encoded))
              .pipe(Effect.andThen(fs.rename(temp, file(value.id))), Effect.mapError(fail));
          });
        return {
          get: (id: string) => lock.withPermit(read(id)),
          latest: () =>
            lock.withPermit(
              Effect.gen(function* () {
                if (!(yield* fs.exists(directory).pipe(Effect.mapError(fail)))) return undefined;
                const names = yield* fs.readDirectory(directory).pipe(Effect.mapError(fail));
                const exams = yield* Effect.forEach(
                  names.filter((name) => name.endsWith(".json")),
                  (name) => read(name.slice(0, -5)),
                );
                return exams.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
              }),
            ),
          create: (value: StoredFinalExam) =>
            lock.withPermit(
              Effect.gen(function* () {
                if (yield* fs.exists(file(value.id)).pipe(Effect.mapError(fail)))
                  return yield* read(value.id);
                yield* write(value);
                return value;
              }),
            ),
          update: (
            id: string,
            revision: number,
            transform: (value: StoredFinalExam) => StoredFinalExam,
          ) =>
            lock.withPermit(
              Effect.gen(function* () {
                const old = yield* read(id);
                if (old.revision !== revision && old.status !== "completed")
                  return yield* new FinalExamError({
                    message: "El examen cambió en otra pestaña.",
                  });
                const next = transform(old);
                if (next === old) return old;
                yield* write(next);
                return next;
              }),
            ),
        };
      }),
    ),
};
