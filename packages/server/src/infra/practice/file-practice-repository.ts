import { Effect, FileSystem, Layer, Path, Schema, Semaphore } from "effect";
import { OpenPracticeAttempt, PracticeAttempt, PracticeReview } from "@proxus/shared";
import {
  PracticeConflict,
  PracticeQuestionNotFound,
  PracticeRepository,
  PracticeRevisionConflict,
  PracticeSerializationError,
  PracticeStorageError,
  StoredPracticeAggregate,
  StoredPracticeQuestion,
  StoredOpenPracticeQuestion,
  scheduleAnswer,
  buildAdaptiveBatchQueue,
  isNonAcademicPracticeDraft,
  type AddQuestionsRequest,
  type AddOpenQuestionsRequest,
  type PracticeError,
  type PracticeRepository as PracticeRepositoryType,
  type StoredPracticeAggregate as StoredPracticeAggregateType,
  type StoredOpenPractice as StoredOpenPracticeType,
  type SubmitOpenAnswerRequest,
  type SubmitAnswerRequest,
} from "../../domain/practice/practice.ts";

const StoredPracticeAggregateFromJson = Schema.fromJsonString(StoredPracticeAggregate);
const V2StoredPracticeAggregate = Schema.Struct({
  storageVersion: Schema.Literal(2),
  revision: Schema.Int,
  topicId: Schema.NonEmptyString,
  generationRequests: Schema.Array(
    Schema.Struct({
      requestId: Schema.NonEmptyString,
      count: Schema.Int,
      questionIds: Schema.Array(Schema.NonEmptyString),
    }),
  ),
  questions: Schema.Array(StoredPracticeQuestion),
  attempts: Schema.Array(PracticeAttempt),
  reviews: Schema.Array(PracticeReview),
  open: Schema.Struct({
    generationRequests: Schema.Array(
      Schema.Struct({
        requestId: Schema.NonEmptyString,
        count: Schema.Int,
        questionIds: Schema.Array(Schema.NonEmptyString),
      }),
    ),
    questions: Schema.Array(StoredOpenPracticeQuestion),
    attempts: Schema.Array(OpenPracticeAttempt),
    reviews: Schema.Array(PracticeReview),
  }),
});
const V2StoredPracticeAggregateFromJson = Schema.fromJsonString(V2StoredPracticeAggregate);
const LegacyStoredPracticeAggregate = Schema.Struct({
  storageVersion: Schema.Literal(1),
  revision: Schema.Int,
  topicId: Schema.NonEmptyString,
  generationRequests: Schema.Array(
    Schema.Struct({
      requestId: Schema.NonEmptyString,
      count: Schema.Int,
      questionIds: Schema.Array(Schema.NonEmptyString),
    }),
  ),
  questions: Schema.Array(StoredPracticeQuestion),
  attempts: Schema.Array(PracticeAttempt),
  reviews: Schema.Array(PracticeReview),
});
const LegacyStoredPracticeAggregateFromJson = Schema.fromJsonString(LegacyStoredPracticeAggregate);
const LegacyStoredOpenPracticeFromJson = Schema.fromJsonString(
  Schema.Struct({
    revision: Schema.Int,
    generationRequests: Schema.Array(
      Schema.Struct({
        requestId: Schema.NonEmptyString,
        count: Schema.Int,
        questionIds: Schema.Array(Schema.NonEmptyString),
      }),
    ),
    questions: Schema.Array(StoredOpenPracticeQuestion),
    attempts: Schema.Array(OpenPracticeAttempt),
    reviews: Schema.Array(PracticeReview),
  }),
);
const emptyOpen = (): StoredOpenPracticeType => ({
  generationRequests: [],
  questions: [],
  attempts: [],
  reviews: [],
});

const emptyAggregate = (topicId: string): StoredPracticeAggregateType => ({
  storageVersion: 3,
  revision: 1,
  topicId,
  generationRequests: [],
  questions: [],
  attempts: [],
  reviews: [],
  open: emptyOpen(),
  batches: [],
});

export const FilePracticeRepository = {
  make: (
    directory: string,
    legacyDirectory?: string,
  ): Effect.Effect<PracticeRepositoryType, never, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const locks = new Map<string, Semaphore.Semaphore>();
      const lockFor = (topicId: string) => {
        const existing = locks.get(topicId);
        if (existing !== undefined) return existing;
        const created = Semaphore.makeUnsafe(1);
        locks.set(topicId, created);
        return created;
      };
      const filePath = (topicId: string) =>
        path.join(directory, `${encodeURIComponent(topicId)}.json`);
      const legacyFilePath = (topicId: string) =>
        path.join(
          legacyDirectory ?? path.join(path.dirname(directory), "practice-open"),
          `${encodeURIComponent(topicId)}.json`,
        );
      const mapStorage = (reason: unknown) => new PracticeStorageError({ reason });
      const mapSerialization = (reason: unknown) => new PracticeSerializationError({ reason });

      const decodeCurrentOrLegacy = (
        json: string,
        topicId: string,
      ): Effect.Effect<StoredPracticeAggregateType, PracticeError> =>
        Schema.decodeUnknownEffect(StoredPracticeAggregateFromJson)(json).pipe(
          Effect.mapError(mapSerialization),
          Effect.catch(() =>
            Schema.decodeUnknownEffect(V2StoredPracticeAggregateFromJson)(json).pipe(
              Effect.map((legacy) => ({
                ...legacy,
                storageVersion: 3 as const,
                topicId,
                batches: [],
              })),
              Effect.mapError(mapSerialization),
              Effect.catch(() =>
                Schema.decodeUnknownEffect(LegacyStoredPracticeAggregateFromJson)(json).pipe(
                  Effect.map((legacy) => ({
                    ...legacy,
                    storageVersion: 3 as const,
                    topicId,
                    open: emptyOpen(),
                    batches: [],
                  })),
                  Effect.mapError(mapSerialization),
                ),
              ),
            ),
          ),
        );

      const read = (topicId: string): Effect.Effect<StoredPracticeAggregateType, PracticeError> =>
        Effect.gen(function* () {
          const file = filePath(topicId);
          const aggregate = (yield* fs.exists(file).pipe(Effect.mapError(mapStorage)))
            ? yield* decodeCurrentOrLegacy(
                yield* fs.readFileString(file).pipe(Effect.mapError(mapStorage)),
                topicId,
              )
            : emptyAggregate(topicId);
          const legacyFile = legacyFilePath(topicId);
          if (
            aggregate.open.questions.length > 0 ||
            !(yield* fs.exists(legacyFile).pipe(Effect.mapError(mapStorage)))
          )
            return aggregate;
          const legacyOpen = yield* Schema.decodeUnknownEffect(LegacyStoredOpenPracticeFromJson)(
            yield* fs.readFileString(legacyFile).pipe(Effect.mapError(mapStorage)),
          ).pipe(Effect.mapError(mapSerialization));
          const { revision: legacyRevision, ...open } = legacyOpen;
          const migrated: StoredPracticeAggregateType = {
            ...aggregate,
            revision: Math.max(aggregate.revision, legacyRevision),
            open,
          };
          yield* write(migrated);
          return migrated;
        });

      const write = (aggregate: StoredPracticeAggregateType): Effect.Effect<void, PracticeError> =>
        Effect.gen(function* () {
          const encoded = yield* Schema.encodeUnknownEffect(StoredPracticeAggregate)(
            aggregate,
          ).pipe(Effect.mapError(mapSerialization));
          const json = JSON.stringify(encoded, null, 2);
          if (json === undefined)
            return yield* new PracticeSerializationError({
              reason: "Practice aggregate did not encode to JSON",
            });
          yield* fs.makeDirectory(directory, { recursive: true }).pipe(Effect.mapError(mapStorage));
          const temporary = path.join(
            directory,
            `.${encodeURIComponent(aggregate.topicId)}.${crypto.randomUUID()}.tmp`,
          );
          yield* fs
            .writeFileString(temporary, `${json}\n`)
            .pipe(
              Effect.andThen(fs.rename(temporary, filePath(aggregate.topicId))),
              Effect.mapError(mapStorage),
              Effect.ensuring(fs.remove(temporary, { force: true }).pipe(Effect.ignore)),
            );
        });

      const addQuestions = (request: AddQuestionsRequest) =>
        lockFor(request.topicId).withPermit(
          Effect.gen(function* () {
            const aggregate = yield* read(request.topicId);
            const existing = aggregate.generationRequests.find(
              (item) => item.requestId === request.requestId,
            );
            if (existing !== undefined) {
              if (existing.count !== request.count)
                return yield* new PracticeConflict({ requestId: request.requestId });
              return { aggregate, created: false } as const;
            }
            const ids = new Set(aggregate.questions.map((question) => question.id));
            if (request.questions.some((question) => ids.has(question.id)))
              return yield* new PracticeConflict({ requestId: request.requestId });
            const next: StoredPracticeAggregateType = {
              ...aggregate,
              revision: aggregate.revision + 1,
              generationRequests: [
                ...aggregate.generationRequests,
                {
                  requestId: request.requestId,
                  count: request.count,
                  questionIds: request.questions.map((question) => question.id),
                },
              ],
              questions: [...aggregate.questions, ...request.questions],
            };
            yield* write(next);
            return { aggregate: next, created: true } as const;
          }),
        );

      const getOpen = (topicId: string) => lockFor(topicId).withPermit(read(topicId));

      const addOpenQuestions = (request: AddOpenQuestionsRequest) =>
        lockFor(request.topicId).withPermit(
          Effect.gen(function* () {
            const aggregate = yield* read(request.topicId);
            const existing = aggregate.open.generationRequests.find(
              (item) => item.requestId === request.requestId,
            );
            if (existing !== undefined) {
              if (existing.count !== request.count)
                return yield* new PracticeConflict({ requestId: request.requestId });
              return { aggregate, created: false } as const;
            }
            const ids = new Set(aggregate.open.questions.map((question) => question.id));
            if (request.questions.some((question) => ids.has(question.id)))
              return yield* new PracticeConflict({ requestId: request.requestId });
            const next: StoredPracticeAggregateType = {
              ...aggregate,
              revision: aggregate.revision + 1,
              open: {
                ...aggregate.open,
                generationRequests: [
                  ...aggregate.open.generationRequests,
                  {
                    requestId: request.requestId,
                    count: request.count,
                    questionIds: request.questions.map((question) => question.id),
                  },
                ],
                questions: [...aggregate.open.questions, ...request.questions],
              },
            };
            yield* write(next);
            return { aggregate: next, created: true } as const;
          }),
        );

      const submitOpenAnswer = (request: SubmitOpenAnswerRequest) =>
        lockFor(request.topicId).withPermit(
          Effect.gen(function* () {
            const aggregate = yield* read(request.topicId);
            const duplicate = aggregate.open.attempts.find(
              (attempt) => attempt.requestId === request.attempt.requestId,
            );
            if (duplicate !== undefined) {
              if (
                duplicate.questionId !== request.attempt.questionId ||
                duplicate.questionVersion !== request.attempt.questionVersion ||
                duplicate.answer !== request.attempt.answer
              )
                return yield* new PracticeConflict({ requestId: request.attempt.requestId });
              const question = aggregate.open.questions.find(
                (item) =>
                  item.id === duplicate.questionId && item.version === duplicate.questionVersion,
              );
              if (question === undefined)
                return yield* new PracticeQuestionNotFound({ questionId: duplicate.questionId });
              return { aggregate, attempt: duplicate, question };
            }
            if (request.expectedRevision !== aggregate.revision)
              return yield* new PracticeRevisionConflict({
                expected: request.expectedRevision,
                actual: aggregate.revision,
              });
            const question = aggregate.open.questions.find(
              (item) =>
                item.id === request.attempt.questionId &&
                item.version === request.attempt.questionVersion,
            );
            if (question === undefined)
              return yield* new PracticeQuestionNotFound({
                questionId: request.attempt.questionId,
              });
            const next: StoredPracticeAggregateType = {
              ...aggregate,
              revision: aggregate.revision + 1,
              open: {
                ...aggregate.open,
                attempts: [...aggregate.open.attempts, request.attempt],
                reviews:
                  request.review === undefined
                    ? aggregate.open.reviews
                    : [
                        ...aggregate.open.reviews.filter(
                          (review) =>
                            !(
                              review.questionId === question.id &&
                              review.questionVersion === question.version
                            ),
                        ),
                        request.review,
                      ],
              },
            };
            yield* write(next);
            return { aggregate: next, attempt: request.attempt, question };
          }),
        );

      const submitAnswer = (request: SubmitAnswerRequest) =>
        lockFor(request.topicId).withPermit(
          Effect.gen(function* () {
            const aggregate = yield* read(request.topicId);
            const duplicate = aggregate.attempts.find(
              (attempt) => attempt.requestId === request.requestId,
            );
            if (duplicate !== undefined) {
              if (
                duplicate.questionId !== request.questionId ||
                duplicate.questionVersion !== request.questionVersion ||
                duplicate.selectedOptionId !== request.selectedOptionId
              ) {
                return yield* new PracticeConflict({ requestId: request.requestId });
              }
              const duplicateQuestion = aggregate.questions.find(
                (question) =>
                  question.id === duplicate.questionId &&
                  question.version === duplicate.questionVersion,
              );
              if (duplicateQuestion === undefined)
                return yield* new PracticeQuestionNotFound({ questionId: duplicate.questionId });
              return { aggregate, attempt: duplicate, question: duplicateQuestion };
            }
            if (request.expectedRevision !== aggregate.revision) {
              return yield* new PracticeRevisionConflict({
                expected: request.expectedRevision,
                actual: aggregate.revision,
              });
            }
            const question = aggregate.questions.find(
              (item) => item.id === request.questionId && item.version === request.questionVersion,
            );
            if (question === undefined)
              return yield* new PracticeQuestionNotFound({ questionId: request.questionId });
            if (!question.options.some((option) => option.id === request.selectedOptionId))
              return yield* new PracticeConflict({ requestId: request.requestId });
            const correct = request.selectedOptionId === question.correctOptionId;
            const previous = aggregate.reviews.find(
              (review) =>
                review.questionId === question.id && review.questionVersion === question.version,
            );
            const scheduled = scheduleAnswer(
              question,
              previous,
              correct,
              new Date(request.answeredAt),
            );
            const attempt = {
              id: crypto.randomUUID(),
              requestId: request.requestId,
              questionId: question.id,
              questionVersion: question.version,
              selectedOptionId: request.selectedOptionId,
              answeredAt: request.answeredAt,
              correct,
              signal: correct ? ("Good" as const) : ("Again" as const),
              kind: scheduled.kind,
              scheduleApplied: scheduled.scheduleApplied,
              dueBefore: scheduled.dueBefore,
              dueAfter: scheduled.review.due,
            };
            const next: StoredPracticeAggregateType = {
              ...aggregate,
              revision: aggregate.revision + 1,
              attempts: [...aggregate.attempts, attempt],
              reviews: [
                ...aggregate.reviews.filter(
                  (review) =>
                    !(
                      review.questionId === question.id &&
                      review.questionVersion === question.version
                    ),
                ),
                scheduled.review,
              ],
            };
            yield* write(next);
            return { aggregate: next, attempt, question };
          }),
        );
      const startBatch = (topicId: string, requestId: string, expectedRevision: number) =>
        lockFor(topicId).withPermit(
          Effect.gen(function* () {
            const aggregate = yield* read(topicId);
            const duplicate = aggregate.batches.find((batch) => batch.requestId === requestId);
            if (duplicate) return aggregate;
            if (aggregate.revision !== expectedRevision)
              return yield* new PracticeRevisionConflict({
                expected: expectedRevision,
                actual: aggregate.revision,
              });
            // Keep old records intact, but do not resurface questions that are plainly editorial.
            const eligibleQuestions = aggregate.questions.filter(
              (question) => !isNonAcademicPracticeDraft(question),
            );
            const signals = new Map(
              eligibleQuestions.map((question) => [
                question.id,
                aggregate.attempts
                  .filter((attempt) => attempt.questionId === question.id)
                  .map((attempt) => attempt.signal) as readonly ("Again" | "Good")[],
              ]),
            );
            const queue = buildAdaptiveBatchQueue(eligibleQuestions, signals).map(
              (questionId, occurrence) => ({
                questionId,
                questionVersion: eligibleQuestions.find((question) => question.id === questionId)!
                  .version,
                occurrence,
              }),
            );
            const batch = {
              id: crypto.randomUUID(),
              mode: "closed" as const,
              requestId,
              bankVersion: aggregate.revision,
              queue,
              position: 0,
              completed: queue.length === 0,
              createdAt: new Date().toISOString(),
              doubtTracking: true,
            };
            const next = {
              ...aggregate,
              revision: aggregate.revision + 1,
              batches: [...aggregate.batches, batch],
            };
            yield* write(next);
            return next;
          }),
        );
      const answerBatch = (
        topicId: string,
        requestId: string,
        selectedOptionId: string,
        doubtful: boolean,
        expectedRevision: number,
        answeredAt: string,
      ) =>
        lockFor(topicId).withPermit(
          Effect.gen(function* () {
            const aggregate = yield* read(topicId);
            const duplicate = aggregate.attempts.find((attempt) => attempt.requestId === requestId);
            if (duplicate !== undefined) {
              if (
                duplicate.selectedOptionId !== selectedOptionId ||
                duplicate.doubtful !== doubtful
              )
                return yield* new PracticeConflict({ requestId });
              const duplicateQuestion = aggregate.questions.find(
                (value) =>
                  value.id === duplicate.questionId && value.version === duplicate.questionVersion,
              );
              if (duplicateQuestion === undefined)
                return yield* new PracticeQuestionNotFound({ questionId: duplicate.questionId });
              return { aggregate, attempt: duplicate, question: duplicateQuestion };
            }
            const batch = aggregate.batches.at(-1);
            const item = batch?.queue[batch.position];
            const question = aggregate.questions.find(
              (value) => value.id === item?.questionId && value.version === item?.questionVersion,
            );
            if (!batch || batch.completed || !item || !question)
              return yield* new PracticeQuestionNotFound({
                questionId: item?.questionId ?? "batch",
              });
            if (aggregate.revision !== expectedRevision)
              return yield* new PracticeRevisionConflict({
                expected: expectedRevision,
                actual: aggregate.revision,
              });
            if (!question.options.some((option) => option.id === selectedOptionId))
              return yield* new PracticeConflict({ requestId });
            const correct = selectedOptionId === question.correctOptionId;
            const attempt = {
              id: crypto.randomUUID(),
              requestId,
              questionId: question.id,
              questionVersion: question.version,
              selectedOptionId,
              answeredAt,
              correct,
              signal: correct ? ("Good" as const) : ("Again" as const),
              kind: "extra" as const,
              scheduleApplied: false,
              dueBefore: null,
              dueAfter: answeredAt,
              doubtful,
              batchId: batch.id,
            };
            const pending = batch.queue
              .slice(batch.position + 1)
              .filter((entry) => !correct || entry.questionId !== question.id);
            const nextBatch = {
              ...batch,
              queue: [...batch.queue.slice(0, batch.position + 1), ...pending],
              position: batch.position + 1,
              completed: pending.length === 0,
            };
            const next = {
              ...aggregate,
              revision: aggregate.revision + 1,
              attempts: [...aggregate.attempts, attempt],
              batches: [...aggregate.batches.slice(0, -1), nextBatch],
            };
            yield* write(next);
            return { aggregate: next, attempt, question };
          }),
        );

      return {
        get: (topicId) => lockFor(topicId).withPermit(read(topicId)),
        addQuestions,
        submitAnswer,
        getOpen,
        addOpenQuestions,
        submitOpenAnswer,
        startBatch,
        answerBatch,
      };
    }),
  layer: (directory: string) =>
    Layer.effect(PracticeRepository)(FilePracticeRepository.make(directory)),
};
