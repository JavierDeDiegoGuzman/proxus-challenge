import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import { AgentMessage } from "../schemas/agent-message.ts";
import { ArtifactSummary } from "../schemas/artifact.ts";

export const TutorChatRequest = Schema.Struct({
  messages: Schema.Array(AgentMessage),
  input: Schema.String,
  maxSteps: Schema.optional(Schema.Number)
});
export type TutorChatRequest = typeof TutorChatRequest.Type;

export const TutorChatResponse = Schema.Struct({
  output: Schema.String,
  newMessages: Schema.Array(AgentMessage),
  messages: Schema.Array(AgentMessage)
});
export type TutorChatResponse = typeof TutorChatResponse.Type;

export const TutorChatStreamEvent = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("message"),
    message: AgentMessage
  }),
  Schema.Struct({
    // An artifact created during this run. Sent beside the conversation, not
    // inside it: the chat shows a button to open it, and the model never sees
    // this event, so the id stays out of its context.
    type: Schema.Literal("artifact"),
    artifact: ArtifactSummary
  }),
  Schema.Struct({
    type: Schema.Literal("done"),
    // Lets the client attach feedback to the exact run that produced the answer.
    traceId: Schema.optional(Schema.String)
  })
]);
export type TutorChatStreamEvent = typeof TutorChatStreamEvent.Type;

export class TutorApi extends HttpApiGroup.make("tutor")
  .add(HttpApiEndpoint.post("chat", "/chat", {
    payload: TutorChatRequest,
    success: TutorChatResponse
  }))
  .prefix("/tutor")
{}
