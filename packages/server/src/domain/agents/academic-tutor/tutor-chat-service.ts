import { Context, Effect, Layer, Stream } from "effect";
import type { TutorChatRequest, TutorChatResponse, TutorChatStreamEvent } from "@proxus/shared";
import { AgentService } from "../agent-service.ts";

const academicTutorInstructions = `You are an academic tutor agent.

You help students understand academic material.
Be precise, pedagogical, and honest about what you can infer from the conversation.`;

export interface TutorChatService {
  readonly sendMessage: (
    input: TutorChatRequest
  ) => Effect.Effect<TutorChatResponse, unknown>;
  readonly streamMessage: (
    input: TutorChatRequest
  ) => Stream.Stream<TutorChatStreamEvent, unknown>;
}

export const TutorChatService = Context.Service<TutorChatService>(
  "@proxus/server/agents/academic-tutor/TutorChatService"
);

export const TutorChatServiceLive = Layer.effect(
  TutorChatService,
  Effect.gen(function* () {
    const agent = yield* AgentService;

    /** Adds the fixed tutor instructions while preserving provider-neutral conversation history. */
    const agentInput = (input: TutorChatRequest) => ({
      input: input.input,
      messages: input.messages,
      instructions: academicTutorInstructions
    });

    return {
      sendMessage: (input) => agent.run(agentInput(input)),
      streamMessage: (input) => agent.stream(agentInput(input)).pipe(
        Stream.map((message): TutorChatStreamEvent => ({ type: "message", message })),
        Stream.concat(Stream.succeed({ type: "done" as const }))
      )
    };
  })
);
