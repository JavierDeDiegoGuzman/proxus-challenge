import { Schema } from "effect";

const TrimmedString = Schema.NonEmptyString.check(
  Schema.makeFilter((value) => value.trim().length > 0),
);

export const PracticeOption = Schema.Struct({
  id: TrimmedString,
  text: TrimmedString,
});
export type PracticeOption = typeof PracticeOption.Type;

export const PracticeQuestion = Schema.Struct({
  id: TrimmedString,
  version: Schema.Int.check(Schema.makeFilter((value) => value > 0)),
  mode: Schema.Literal("closed"),
  objective: TrimmedString,
  prompt: TrimmedString,
  options: Schema.Array(PracticeOption).check(
    Schema.makeFilter(
      (options) =>
        options.length >= 2 && new Set(options.map((option) => option.id)).size === options.length,
    ),
  ),
  source: Schema.Struct({
    materialId: TrimmedString,
    title: TrimmedString,
    pages: Schema.NonEmptyArray(Schema.Int.check(Schema.makeFilter((value) => value > 0))),
  }),
  createdAt: Schema.String,
});
export type PracticeQuestion = typeof PracticeQuestion.Type;

export const ReviewSignal = Schema.Literals(["Again", "Good"]);
export type ReviewSignal = typeof ReviewSignal.Type;

export const PracticeKind = Schema.Literals(["recommended", "extra"]);
export type PracticeKind = typeof PracticeKind.Type;

export const PracticeAttempt = Schema.Struct({
  id: TrimmedString,
  requestId: TrimmedString,
  questionId: TrimmedString,
  questionVersion: Schema.Int,
  selectedOptionId: TrimmedString,
  answeredAt: Schema.String,
  correct: Schema.Boolean,
  signal: ReviewSignal,
  kind: PracticeKind,
  scheduleApplied: Schema.Boolean,
  dueBefore: Schema.NullOr(Schema.String),
  dueAfter: Schema.String,
  /** Absent only on attempts recorded before doubtful answers were introduced. */
  doubtful: Schema.optional(Schema.Boolean),
  /** Batches use this to keep first answers separate from ordinary practice history. */
  batchId: Schema.optional(TrimmedString),
});
export type PracticeAttempt = typeof PracticeAttempt.Type;

export const PracticeReview = Schema.Struct({
  questionId: TrimmedString,
  questionVersion: Schema.Int,
  due: Schema.String,
  lastReview: Schema.NullOr(Schema.String),
  stability: Schema.Number,
  difficulty: Schema.Number,
  elapsedDays: Schema.Number,
  scheduledDays: Schema.Number,
  reps: Schema.Int,
  lapses: Schema.Int,
  learningSteps: Schema.Int,
  state: Schema.Int,
  algorithm: Schema.Literal("ts-fsrs@5.4.2"),
  requestedRetention: Schema.Literal(0.9),
});
export type PracticeReview = typeof PracticeReview.Type;

export const PracticeQueueItem = Schema.Struct({
  question: PracticeQuestion,
  kind: PracticeKind,
  reason: TrimmedString,
  due: Schema.NullOr(Schema.String),
});
export type PracticeQueueItem = typeof PracticeQueueItem.Type;

export const TopicPractice = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  revision: Schema.Int.check(Schema.makeFilter((value) => value > 0)),
  topicId: TrimmedString,
  questions: Schema.Array(PracticeQuestion),
  attempts: Schema.Array(PracticeAttempt),
  reviews: Schema.Array(PracticeReview),
  recommended: Schema.Array(PracticeQueueItem),
  extra: Schema.Array(PracticeQueueItem),
});
export type TopicPractice = typeof TopicPractice.Type;

export const GeneratePracticeQuestionsInput = Schema.Struct({
  requestId: TrimmedString,
  count: Schema.Int.check(Schema.makeFilter((value) => value >= 1 && value <= 10)),
});
export type GeneratePracticeQuestionsInput = typeof GeneratePracticeQuestionsInput.Type;

export const GeneratePracticeQuestionsResponse = Schema.Struct({
  practice: TopicPractice,
  created: Schema.Boolean,
});
export type GeneratePracticeQuestionsResponse = typeof GeneratePracticeQuestionsResponse.Type;

export const SubmitPracticeAnswerInput = Schema.Struct({
  requestId: TrimmedString,
  questionId: TrimmedString,
  questionVersion: Schema.Int.check(Schema.makeFilter((value) => value > 0)),
  selectedOptionId: TrimmedString,
  expectedRevision: Schema.Int.check(Schema.makeFilter((value) => value > 0)),
});
export type SubmitPracticeAnswerInput = typeof SubmitPracticeAnswerInput.Type;

export const SubmitPracticeAnswerResponse = Schema.Struct({
  attempt: PracticeAttempt,
  explanation: TrimmedString,
  correctOptionId: TrimmedString,
  practice: TopicPractice,
});
export type SubmitPracticeAnswerResponse = typeof SubmitPracticeAnswerResponse.Type;

export const PracticeBatchMode = Schema.Literals(["closed", "open"]);
export const PracticeBatchItem = Schema.Struct({
  questionId: TrimmedString,
  questionVersion: Schema.Int,
  occurrence: Schema.Int,
});
export const PracticeBatch = Schema.Struct({
  id: TrimmedString,
  mode: PracticeBatchMode,
  requestId: TrimmedString,
  bankVersion: Schema.Int,
  queue: Schema.Array(PracticeBatchItem),
  position: Schema.Int,
  completed: Schema.Boolean,
  createdAt: Schema.String,
  /** Missing on batches created before doubts were recorded. */ doubtTracking: Schema.optional(
    Schema.Boolean,
  ),
});
export const PracticeBatchScore = Schema.Struct({ netPoints: Schema.Int, grade: Schema.Number });
export const PracticeBatchComparison = Schema.Struct({
  total: Schema.Int,
  withDoubtfulAnswers: PracticeBatchScore,
  ifDoubtfulWereBlank: PracticeBatchScore,
  doubtfulNetEffect: Schema.Int,
});
/** Corrección revelada únicamente al completar una tanda tipo test. */
export const PracticeBatchReviewItem = Schema.Struct({
  question: PracticeQuestion,
  selectedOptionId: TrimmedString,
  correctOptionId: TrimmedString,
  correct: Schema.Boolean,
  doubtful: Schema.Boolean,
});
export type PracticeBatchReviewItem = typeof PracticeBatchReviewItem.Type;
export const PracticeBatchState = Schema.Struct({
  revision: Schema.Int,
  topicId: TrimmedString,
  mode: PracticeBatchMode,
  batch: Schema.NullOr(PracticeBatch),
  question: Schema.NullOr(PracticeQuestion),
  uniqueTotal: Schema.Int,
  uniqueCompleted: Schema.Int,
  reinforcementsPending: Schema.Int,
  comparisonStatus: Schema.Literals(["pending", "available", "unavailable"]),
  comparison: Schema.NullOr(PracticeBatchComparison),
  review: Schema.NullOr(Schema.Array(PracticeBatchReviewItem)),
});
export const StartPracticeBatchInput = Schema.Struct({
  requestId: TrimmedString,
  mode: PracticeBatchMode,
  expectedRevision: Schema.Int,
});
export const AnswerPracticeBatchInput = Schema.Struct({
  requestId: TrimmedString,
  selectedOptionId: TrimmedString,
  doubtful: Schema.Boolean,
  expectedRevision: Schema.Int,
});
export const PracticeBatchAnswerResponse = Schema.Struct({
  state: PracticeBatchState,
  signal: ReviewSignal,
  correctOptionId: TrimmedString,
});
