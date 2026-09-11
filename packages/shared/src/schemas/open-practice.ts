import { Schema } from "effect";

const Text = Schema.NonEmptyString.check(Schema.makeFilter((value) => value.trim().length > 0));
const Pages = Schema.NonEmptyArray(Schema.Int.check(Schema.makeFilter((value) => value > 0)));

export const OpenPracticeQuestion = Schema.Struct({
  id: Text,
  version: Schema.Int,
  mode: Schema.Literal("open"),
  objective: Text,
  prompt: Text,
  source: Schema.Struct({ materialId: Text, title: Text, pages: Pages }),
  createdAt: Schema.String,
});
export type OpenPracticeQuestion = typeof OpenPracticeQuestion.Type;

export const OpenEvaluation = Schema.Struct({
  status: Schema.Literals(["evaluated", "not-evaluable"]),
  level: Schema.Literals(["complete", "partial", "incorrect", "ambiguous"]),
  score: Schema.optional(Schema.Int.check(Schema.makeFilter((value) => value >= 1 && value <= 10))),
  covered: Schema.Array(Text),
  missing: Schema.Array(Text),
  corrections: Schema.Array(Text),
  summary: Text,
});
export type OpenEvaluation = typeof OpenEvaluation.Type;

export const OpenPracticeAttempt = Schema.Struct({
  id: Text,
  requestId: Text,
  questionId: Text,
  questionVersion: Schema.Int,
  answer: Text,
  answeredAt: Schema.String,
  evaluation: OpenEvaluation,
  signal: Schema.NullOr(Schema.Literals(["Again", "Good"])),
  dueAfter: Schema.NullOr(Schema.String),
  kind: Schema.NullOr(Schema.Literals(["recommended", "extra"])),
  scheduleApplied: Schema.Boolean,
});
export type OpenPracticeAttempt = typeof OpenPracticeAttempt.Type;

export const OpenPracticeReview = Schema.Struct({
  questionId: Text,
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
export const OpenPracticeState = Schema.Struct({
  revision: Schema.Int,
  questions: Schema.Array(OpenPracticeQuestion),
  attempts: Schema.Array(OpenPracticeAttempt),
  reviews: Schema.Array(OpenPracticeReview),
});
export type OpenPracticeState = typeof OpenPracticeState.Type;

/** count: 0 prepares a coverage-oriented bank from the complete source; 1–5 remains available for legacy callers. */
export const OpenGenerateInput = Schema.Struct({
  requestId: Text,
  count: Schema.Int.check(Schema.makeFilter((n) => n >= 0 && n <= 5)),
});
export const OpenSubmitInput = Schema.Struct({
  requestId: Text,
  questionId: Text,
  questionVersion: Schema.Int,
  answer: Text,
  expectedRevision: Schema.Int,
});
export const OpenSubmitResponse = Schema.Struct({
  attempt: OpenPracticeAttempt,
  practice: OpenPracticeState,
});
