import { Schema } from "effect";

export const FeedbackRating = Schema.Union([
  Schema.Literal("up"),
  Schema.Literal("down")
]);
export type FeedbackRating = typeof FeedbackRating.Type;

/**
 * Why an answer did not help, in the student's terms.
 *
 * A thumbs-down alone cannot tell a broken answer from a wrong one, and those
 * are fixed in different places. `broken` is the one that matters most for the
 * harness: if the student saw something broken and the trace says `clean`, the
 * observability has a blind spot.
 */
export const FeedbackReason = Schema.Union([
  Schema.Literal("broken"),
  Schema.Literal("wrong"),
  Schema.Literal("not-done"),
  Schema.Literal("unclear"),
  Schema.Literal("other")
]);
export type FeedbackReason = typeof FeedbackReason.Type;

/** Where a rating points once it is joined to the run's trace. */
export const FeedbackBucket = Schema.Union([
  /** The trace already flagged the scaffolding. */
  Schema.Literal("harness"),
  /** The student saw something broken and the trace said `clean`. */
  Schema.Literal("trace-blind-spot"),
  /** The run executed cleanly and the answer was still not good enough. */
  Schema.Literal("model"),
  Schema.Literal("positive"),
  /** No trace to join, so nothing to conclude. */
  Schema.Literal("no-trace")
]);
export type FeedbackBucket = typeof FeedbackBucket.Type;

/**
 * Feedback is attached to a *trace*, not just to a message.
 *
 * That link is the whole point: a thumbs-down on its own only says "this was
 * bad". A thumbs-down joined to the run's trace says whether that answer came
 * from a run whose step budget ran out, whose tool calls failed, or which never
 * opened the material it was asked about. Bad answers can then be split into
 * "the scaffolding got in the way" and "the model actually got it wrong",
 * which are fixed in completely different places.
 */
export const SubmitFeedbackRequest = Schema.Struct({
  traceId: Schema.optional(Schema.String),
  rating: FeedbackRating,
  reason: Schema.optional(FeedbackReason),
  comment: Schema.optional(Schema.String),
  /** Short excerpt of the rated answer, so stored feedback is readable on its own. */
  excerpt: Schema.optional(Schema.String)
});
export type SubmitFeedbackRequest = typeof SubmitFeedbackRequest.Type;

export const FeedbackRecord = Schema.Struct({
  id: Schema.String,
  traceId: Schema.optional(Schema.String),
  rating: FeedbackRating,
  reason: Schema.optional(FeedbackReason),
  comment: Schema.optional(Schema.String),
  excerpt: Schema.optional(Schema.String),
  bucket: Schema.optional(FeedbackBucket),
  traceSignals: Schema.optional(Schema.Array(Schema.String)),
  createdAt: Schema.String
});
export type FeedbackRecord = typeof FeedbackRecord.Type;
