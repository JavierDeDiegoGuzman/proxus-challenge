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

export const AgentMessage = Schema.Union([
  UserMessage,
  AssistantMessage
]);
export type AgentMessage = typeof AgentMessage.Type;
