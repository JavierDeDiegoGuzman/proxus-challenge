import { Schema } from "effect";
const Text = Schema.NonEmptyString.check(Schema.makeFilter((value) => value.trim().length > 0));
export const RecallFeedback = Schema.Struct({
  status: Schema.Literals(["evaluated", "not-evaluable"]),
  remembered: Schema.Array(Text),
  missing: Schema.Array(Text),
  corrections: Schema.Array(Schema.Struct({ claim: Text, correction: Text, reason: Text })),
  summary: Text,
});
export const RecallAttempt = Schema.Struct({
  id: Text,
  requestId: Text,
  blockId: Text,
  blockVersion: Schema.Int,
  answer: Text,
  assisted: Schema.Boolean,
  improvement: Schema.Boolean,
  answeredAt: Schema.String,
  feedback: RecallFeedback,
});
export const RecallState = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  revision: Schema.Int,
  topicId: Text,
  activeBlockId: Schema.NullOr(Text),
  attempts: Schema.Array(RecallAttempt),
});
export const SubmitRecallInput = Schema.Struct({
  requestId: Text,
  blockId: Text,
  blockVersion: Schema.Int,
  answer: Text,
  assisted: Schema.Boolean,
  improvement: Schema.Boolean,
  expectedRevision: Schema.Int,
});
export const SubmitRecallResponse = Schema.Struct({ attempt: RecallAttempt, recall: RecallState });
