import { Schema } from "effect";

const Text = Schema.NonEmptyString.check(Schema.makeFilter((value) => value.trim().length > 0));
const Pages = Schema.NonEmptyArray(Schema.Int.check(Schema.makeFilter((value) => value > 0)));

export const StudyOption = Schema.Struct({ id: Text, text: Text });
export const StudyQuestion = Schema.Struct({
  id: Text,
  kind: Schema.Literals(["true-false", "two-options"]),
  prompt: Text,
  options: Schema.Array(StudyOption).check(Schema.makeFilter((value) => value.length === 2)),
});
export type StudyQuestion = typeof StudyQuestion.Type;

export const StudyBlock = Schema.Struct({
  id: Text,
  title: Text,
  content: Text,
  pages: Pages,
  question: StudyQuestion,
});
export type StudyBlock = typeof StudyBlock.Type;

export const StudyAttempt = Schema.Struct({
  id: Text,
  requestId: Text,
  questionId: Text,
  selectedOptionId: Text,
  answeredAt: Schema.String,
  correct: Schema.Boolean,
  explanation: Text,
});
export type StudyAttempt = typeof StudyAttempt.Type;

export const StudyState = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  revision: Schema.Int.check(Schema.makeFilter((value) => value > 0)),
  topicId: Text,
  blocks: Schema.Array(StudyBlock),
  attempts: Schema.Array(StudyAttempt),
});
export type StudyState = typeof StudyState.Type;

export const GenerateStudyInput = Schema.Struct({
  requestId: Text,
  regenerate: Schema.optional(Schema.Boolean),
});
export type GenerateStudyInput = typeof GenerateStudyInput.Type;
export const GenerateStudyResponse = Schema.Struct({ study: StudyState, created: Schema.Boolean });
export type GenerateStudyResponse = typeof GenerateStudyResponse.Type;

export const SubmitStudyAnswerInput = Schema.Struct({
  requestId: Text,
  questionId: Text,
  selectedOptionId: Text,
  expectedRevision: Schema.Int.check(Schema.makeFilter((value) => value > 0)),
});
export type SubmitStudyAnswerInput = typeof SubmitStudyAnswerInput.Type;
export const SubmitStudyAnswerResponse = Schema.Struct({
  attempt: StudyAttempt,
  study: StudyState,
});
export type SubmitStudyAnswerResponse = typeof SubmitStudyAnswerResponse.Type;
