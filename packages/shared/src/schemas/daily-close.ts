import { Schema } from "effect";

const Text = Schema.NonEmptyString.check(Schema.makeFilter((value) => value.trim().length > 0));
const OptionalText = Schema.optional(Schema.NullOr(Schema.String));
const OptionalSummary = Schema.optional(
  Schema.NullOr(
    Schema.Struct({
      day: Text,
      timeZone: Text,
      activeSeconds: Schema.Int,
      completedBatches: Schema.Int,
      completedExams: Schema.Int,
      socraticMessages: Schema.Int,
      openAnswers: Schema.Int,
      recallAttempts: Schema.Int,
    }),
  ),
);
export const DailyCloseActivity = Schema.Struct({
  day: Text,
  timeZone: Text,
  activeSeconds: Schema.Int,
});

/** Existing records omit the completion fields; optional fields keep them compatible. */
export const DailyClose = Schema.Struct({
  id: Text,
  requestId: Text,
  topicId: Text,
  closedAt: Schema.String,
  note: Schema.NullOr(Schema.String),
  nextStep: Text,
  phase: Schema.Int,
  signal: Schema.NullOr(Schema.String),
  date: Schema.NullOr(Schema.String),
  activity: Schema.Array(Schema.String),
  resumedAt: OptionalText,
  dismissedAt: OptionalText,
  summary: OptionalSummary,
});
export type DailyClose = typeof DailyClose.Type;
export const DailyCloseState = Schema.Struct({
  last: Schema.NullOr(DailyClose),
  history: Schema.optional(Schema.Array(DailyClose)),
});
export type DailyCloseState = typeof DailyCloseState.Type;
export const SaveDailyClose = Schema.Struct({
  requestId: Text,
  note: Schema.NullOr(Schema.String),
  nextStep: Text,
  phase: Schema.Int,
  signal: Schema.NullOr(Schema.String),
  date: Schema.NullOr(Schema.String),
  activity: Schema.optional(DailyCloseActivity),
});
export const UpdateDailyClose = Schema.Struct({ requestId: Text });
export const PendingDailyClose = Schema.Struct({
  close: DailyClose,
  topic: Schema.NullOr(Schema.Struct({ id: Text, title: Text })),
});
export const PendingDailyCloseState = Schema.Struct({
  pending: Schema.NullOr(PendingDailyClose),
});
export type PendingDailyCloseState = typeof PendingDailyCloseState.Type;
