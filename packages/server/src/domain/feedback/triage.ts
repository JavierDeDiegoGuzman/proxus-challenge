import type { FeedbackBucket, FeedbackRating, FeedbackReason, FeedbackRecord } from "@proxus/shared";
import type { AgentTrace } from "../observability/trace.ts";

/**
 * What a rating means once it is joined to the run that produced the answer.
 *
 * A reviewer's first note on the feedback buttons was that a thumbs-down ended
 * in a JSON file and nothing else happened. This is the step that gives it a
 * consequence: every negative rating lands in a bucket that names where the fix
 * belongs, and becomes a candidate eval case built from the real input.
 */
export const triageFeedback = (
  feedback: { readonly rating: FeedbackRating; readonly reason?: FeedbackReason | undefined },
  trace: AgentTrace | undefined
): FeedbackBucket => {
  if (feedback.rating === "up") {
    return "positive";
  }

  if (trace === undefined) {
    return "no-trace";
  }

  if (trace.attribution === "scaffolding-suspected") {
    return "harness";
  }

  // The student saw something broken and the trace found nothing wrong. This
  // is the case that exposed the leak: it is a bug in the observability, not in
  // the model, and it is the most valuable rating the product can receive.
  if (feedback.reason === "broken") {
    return "trace-blind-spot";
  }

  return "model";
};

export interface EvalCandidate {
  readonly feedbackId: string;
  readonly traceId: string;
  readonly bucket: FeedbackBucket;
  readonly reason: FeedbackReason | undefined;
  readonly comment: string | undefined;
  /** What the student asked. The history is not stored in the trace, only this turn. */
  readonly input: string;
  /** The answer that was rated down, kept as the counterexample. */
  readonly rejectedOutput: string;
  readonly signals: readonly string[];
  readonly createdAt: string;
}

/** Only negative ratings joined to a trace become eval candidates. */
export const evalCandidateFrom = (record: FeedbackRecord, trace: AgentTrace | undefined): EvalCandidate | undefined => {
  if (record.rating !== "down" || trace === undefined) {
    return undefined;
  }

  return {
    feedbackId: record.id,
    traceId: trace.traceId,
    bucket: triageFeedback(record, trace),
    reason: record.reason,
    comment: record.comment,
    input: trace.input,
    rejectedOutput: trace.output,
    signals: trace.signals,
    createdAt: record.createdAt
  };
};
