import { Schema } from "effect";
import { PracticeQuestion, PracticeBatchComparison } from "./practice.ts";
const Text = Schema.NonEmptyString;
export const FinalExamAnswer = Schema.Struct({
  questionId: Text,
  selectedOptionId: Schema.NullOr(Text),
  doubtful: Schema.Boolean,
});
export const FinalExamPublic = Schema.Struct({
  id: Text,
  revision: Schema.Int,
  status: Schema.Literals(["in-progress", "completed"]),
  questions: Schema.Array(PracticeQuestion),
  answers: Schema.Array(FinalExamAnswer),
  createdAt: Schema.String,
  completedAt: Schema.NullOr(Schema.String),
  comparison: Schema.NullOr(PracticeBatchComparison),
});
export type FinalExamPublic = typeof FinalExamPublic.Type;
export const FinalExamPreview = Schema.Struct({
  materials: Schema.Array(Schema.Struct({ id: Text, title: Text })),
  pendingMaterials: Schema.Array(Schema.Struct({ id: Text, title: Text })),
  questionCount: Schema.Int,
  activeExam: Schema.NullOr(FinalExamPublic),
});
export type FinalExamPreview = typeof FinalExamPreview.Type;
export const CreateFinalExamInput = Schema.Struct({ requestId: Text });
export const SaveFinalExamAnswerInput = Schema.Struct({
  requestId: Text,
  questionId: Text,
  selectedOptionId: Schema.NullOr(Text),
  doubtful: Schema.Boolean,
  expectedRevision: Schema.Int,
});
export const FinishFinalExamInput = Schema.Struct({
  requestId: Text,
  expectedRevision: Schema.Int,
});
export const FinalExamResult = Schema.Struct({
  exam: FinalExamPublic,
  solutions: Schema.Array(
    Schema.Struct({ questionId: Text, correctOptionId: Text, explanation: Text }),
  ),
});
export type FinalExamResult = typeof FinalExamResult.Type;
