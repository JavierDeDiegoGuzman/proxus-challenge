import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import { AgentMessage } from "../schemas/agent-message.ts";
import { ApiErrors } from "./errors.ts";

export const MAX_AGENT_STEPS = 8;
export const AgentStepBudget = Schema.Number.check(
  Schema.makeFilter((n) => Number.isInteger(n) && n >= 1 && n <= MAX_AGENT_STEPS),
);

export const TutorChatRequest = Schema.Struct({
  messages: Schema.Array(AgentMessage),
  input: Schema.String,
  maxSteps: Schema.optional(AgentStepBudget),
});
export type TutorChatRequest = typeof TutorChatRequest.Type;

export const TutorChatResponse = Schema.Struct({
  output: Schema.String,
  newMessages: Schema.Array(AgentMessage),
  messages: Schema.Array(AgentMessage),
});
export type TutorChatResponse = typeof TutorChatResponse.Type;

export const TutorChatStreamEvent = Schema.Union([
  Schema.Struct({ type: Schema.Literal("error"), message: Schema.String }),
  Schema.Struct({
    type: Schema.Literal("message"),
    message: AgentMessage,
  }),
  Schema.Struct({
    type: Schema.Literal("done"),
  }),
]);
export type TutorChatStreamEvent = typeof TutorChatStreamEvent.Type;

export class TutorApi extends HttpApiGroup.make("tutor")
  .add(
    HttpApiEndpoint.post("chat", "/chat", {
      payload: TutorChatRequest,
      success: TutorChatResponse,
      error: ApiErrors,
    }),
  )
  .prefix("/tutor") {}
