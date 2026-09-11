import { Effect, FileSystem, Layer, Path, Schema, Semaphore } from "effect";
import { StudyAttempt } from "@proxus/shared";
import {
  StudyConflict,
  StudyQuestionNotFound,
  StudyRepository,
  StudyRevisionConflict,
  StudySerializationError,
  StudyStorageError,
  StoredStudyAggregate,
  type StudyError,
  type StudyRepository as StudyRepositoryType,
  type StoredStudyAggregate as StoredStudyAggregateType,
  type StoredStudyBlock,
} from "../../domain/study/study.ts";

const StoredStudyAggregateFromJson = Schema.fromJsonString(StoredStudyAggregate);
const empty = (topicId: string): StoredStudyAggregateType => ({
  storageVersion: 1,
  revision: 1,
  topicId,
  generationRequestId: null,
  blocks: [],
  attempts: [],
});

export const FileStudyRepository = {
  make: (
    directory: string,
  ): Effect.Effect<StudyRepositoryType, never, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const locks = new Map<string, Semaphore.Semaphore>();
      const lockFor = (topicId: string) =>
        locks.get(topicId) ??
        (() => {
          const lock = Semaphore.makeUnsafe(1);
          locks.set(topicId, lock);
          return lock;
        })();
      const filePath = (topicId: string) =>
        path.join(directory, `${encodeURIComponent(topicId)}.json`);
      const storage = (reason: unknown) => new StudyStorageError({ reason });
      const serialization = (reason: unknown) => new StudySerializationError({ reason });
      const read = (topicId: string): Effect.Effect<StoredStudyAggregateType, StudyError> =>
        Effect.gen(function* () {
          const file = filePath(topicId);
          if (!(yield* fs.exists(file).pipe(Effect.mapError(storage)))) return empty(topicId);
          return yield* Schema.decodeUnknownEffect(StoredStudyAggregateFromJson)(
            yield* fs.readFileString(file).pipe(Effect.mapError(storage)),
          ).pipe(Effect.mapError(serialization));
        });
      const write = (aggregate: StoredStudyAggregateType): Effect.Effect<void, StudyError> =>
        Effect.gen(function* () {
          const encoded = yield* Schema.encodeUnknownEffect(StoredStudyAggregate)(aggregate).pipe(
            Effect.mapError(serialization),
          );
          const json = JSON.stringify(encoded, null, 2);
          if (json === undefined)
            return yield* new StudySerializationError({
              reason: "Study aggregate did not encode to JSON",
            });
          yield* fs.makeDirectory(directory, { recursive: true }).pipe(Effect.mapError(storage));
          const temporary = path.join(
            directory,
            `.${encodeURIComponent(aggregate.topicId)}.${crypto.randomUUID()}.tmp`,
          );
          yield* fs
            .writeFileString(temporary, `${json}\n`)
            .pipe(
              Effect.andThen(fs.rename(temporary, filePath(aggregate.topicId))),
              Effect.mapError(storage),
              Effect.ensuring(fs.remove(temporary, { force: true }).pipe(Effect.ignore)),
            );
        });
      const saveGenerated = (
        topicId: string,
        requestId: string,
        blocks: readonly StoredStudyBlock[],
        options?: { readonly replace?: boolean },
      ) =>
        lockFor(topicId).withPermit(
          Effect.gen(function* () {
            const aggregate = yield* read(topicId);
            if (aggregate.blocks.length > 0) {
              if (aggregate.generationRequestId === requestId)
                return { aggregate, created: false } as const;
              if (options?.replace) {
                const next: StoredStudyAggregateType = {
                  ...aggregate,
                  revision: aggregate.revision + 1,
                  generationRequestId: requestId,
                  blocks: [...blocks],
                  attempts: [],
                };
                yield* write(next);
                return { aggregate: next, created: true } as const;
              }
              return { aggregate, created: false } as const;
            }
            const next: StoredStudyAggregateType = {
              ...aggregate,
              revision: aggregate.revision + 1,
              generationRequestId: requestId,
              blocks: [...blocks],
            };
            yield* write(next);
            return { aggregate: next, created: true } as const;
          }),
        );
      const submit = (
        topicId: string,
        input: {
          readonly requestId: string;
          readonly questionId: string;
          readonly selectedOptionId: string;
          readonly expectedRevision: number;
          readonly answeredAt: string;
        },
      ) =>
        lockFor(topicId).withPermit(
          Effect.gen(function* () {
            const aggregate = yield* read(topicId);
            const duplicate = aggregate.attempts.find(
              (attempt) => attempt.requestId === input.requestId,
            );
            if (duplicate !== undefined) {
              if (
                duplicate.questionId !== input.questionId ||
                duplicate.selectedOptionId !== input.selectedOptionId
              )
                return yield* new StudyConflict({ requestId: input.requestId });
              return { aggregate, attempt: duplicate };
            }
            if (input.expectedRevision !== aggregate.revision)
              return yield* new StudyRevisionConflict({
                expected: input.expectedRevision,
                actual: aggregate.revision,
              });
            const question = aggregate.blocks
              .map((block) => block.question)
              .find((item) => item.id === input.questionId);
            if (question === undefined)
              return yield* new StudyQuestionNotFound({ questionId: input.questionId });
            if (!question.options.some((option) => option.id === input.selectedOptionId))
              return yield* new StudyConflict({ requestId: input.requestId });
            const attempt: typeof StudyAttempt.Type = {
              id: crypto.randomUUID(),
              requestId: input.requestId,
              questionId: question.id,
              selectedOptionId: input.selectedOptionId,
              answeredAt: input.answeredAt,
              correct: input.selectedOptionId === question.correctOptionId,
              explanation: question.explanation,
            };
            const next: StoredStudyAggregateType = {
              ...aggregate,
              revision: aggregate.revision + 1,
              attempts: [...aggregate.attempts, attempt],
            };
            yield* write(next);
            return { aggregate: next, attempt };
          }),
        );
      return {
        get: (topicId) => lockFor(topicId).withPermit(read(topicId)),
        saveGenerated,
        submit,
      };
    }),
  layer: (directory: string) => Layer.effect(StudyRepository)(FileStudyRepository.make(directory)),
};
