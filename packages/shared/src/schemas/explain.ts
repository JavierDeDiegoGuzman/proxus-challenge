import { Schema } from "effect";

const Text = Schema.NonEmptyString.check(Schema.makeFilter((value) => value.trim().length > 0));

export const ExplainMessage = Schema.Struct({
  id: Text,
  requestId: Schema.NullOr(Text),
  role: Schema.Literals(["student", "tutor"]),
  content: Text,
  createdAt: Schema.String,
});
export type ExplainMessage = typeof ExplainMessage.Type;

export const ExplainEvidence = Schema.Struct({
  studentMessageIds: Schema.Array(Text),
  pages: Schema.NonEmptyArray(Schema.Int.check(Schema.makeFilter((value) => value > 0))),
});
export const ExplainStrength = Schema.Struct({ idea: Text, evidence: ExplainEvidence });
export const ExplainGap = Schema.Struct({
  kind: Schema.Literals(["absent", "incomplete"]),
  idea: Text,
  evidence: ExplainEvidence,
});
export const ExplainError = Schema.Struct({
  claim: Text,
  correction: Text,
  rationale: Text,
  evidence: ExplainEvidence,
});
export const ExplainReport = Schema.Struct({
  requestId: Text,
  conversationRevision: Schema.Int.check(Schema.makeFilter((value) => value > 0)),
  createdAt: Schema.String,
  strengths: Schema.Array(ExplainStrength),
  gaps: Schema.Array(ExplainGap),
  errors: Schema.Array(ExplainError),
  recommendation: Text,
});
export type ExplainReport = typeof ExplainReport.Type;

export const ExplainSession = Schema.Struct({
  id: Text,
  blockId: Text,
  blockVersion: Schema.Int.check(Schema.makeFilter((value) => value > 0)),
  createdAt: Schema.String,
  messages: Schema.Array(ExplainMessage),
  report: Schema.NullOr(ExplainReport),
});
export type ExplainSession = typeof ExplainSession.Type;
export const ExplainBlock = Schema.Struct({
  id: Text,
  title: Text,
  pages: Schema.NonEmptyArray(Schema.Int),
});
export type ExplainBlock = typeof ExplainBlock.Type;

export const ExplainState = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  revision: Schema.Int.check(Schema.makeFilter((value) => value > 0)),
  topicId: Text,
  blocks: Schema.Array(ExplainBlock),
  sessions: Schema.Array(ExplainSession),
});
export type ExplainState = typeof ExplainState.Type;

export const StartExplainInput = Schema.Struct({ requestId: Text, blockId: Text });
export type StartExplainInput = typeof StartExplainInput.Type;
export const StartExplainResponse = Schema.Struct({
  explain: ExplainState,
  session: ExplainSession,
  created: Schema.Boolean,
});
export type StartExplainResponse = typeof StartExplainResponse.Type;

export const SendExplainMessageInput = Schema.Struct({
  requestId: Text,
  content: Text,
  expectedRevision: Schema.Int.check(Schema.makeFilter((value) => value > 0)),
});
export type SendExplainMessageInput = typeof SendExplainMessageInput.Type;
export const SendExplainMessageResponse = Schema.Struct({
  explain: ExplainState,
  session: ExplainSession,
});
export type SendExplainMessageResponse = typeof SendExplainMessageResponse.Type;
export const FinishExplainInput = Schema.Struct({
  requestId: Text,
  expectedRevision: Schema.Int.check(Schema.makeFilter((value) => value > 0)),
});
export type FinishExplainInput = typeof FinishExplainInput.Type;
export const FinishExplainResponse = Schema.Struct({
  explain: ExplainState,
  session: ExplainSession,
});
export type FinishExplainResponse = typeof FinishExplainResponse.Type;
