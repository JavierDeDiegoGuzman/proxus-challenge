import { Schema } from "effect";

export const UserMessage = Schema.Struct({
  role: Schema.Literal("user"),
  content: Schema.String
});
export type UserMessage = typeof UserMessage.Type;

export const AssistantMessage = Schema.Struct({
  role: Schema.Literal("assistant"),
  content: Schema.String
});
export type AssistantMessage = typeof AssistantMessage.Type;

export const ToolCallMessage = Schema.Struct({
  role: Schema.Literal("tool-call"),
  name: Schema.String,
  input: Schema.Unknown,
  // Pairs the call with its result, and carries the provider's thought
  // signature back to it. Optional so older histories still decode.
  id: Schema.optional(Schema.String),
  signature: Schema.optional(Schema.String)
});
export type ToolCallMessage = typeof ToolCallMessage.Type;

export const ToolResultMessage = Schema.Struct({
  role: Schema.Literal("tool-result"),
  name: Schema.String,
  result: Schema.Unknown,
  isFailure: Schema.Boolean,
  id: Schema.optional(Schema.String)
});
export type ToolResultMessage = typeof ToolResultMessage.Type;

export const AgentMessage = Schema.Union([
  UserMessage,
  AssistantMessage,
  ToolCallMessage,
  ToolResultMessage
]);
export type AgentMessage = typeof AgentMessage.Type;
