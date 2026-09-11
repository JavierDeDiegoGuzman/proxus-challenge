import { Context, Effect, Layer, Stream } from "effect";
import { LanguageModel } from "effect/unstable/ai";
import type { TutorChatRequest, TutorChatResponse, TutorChatStreamEvent } from "@proxus/shared";
import { ArtifactRepository } from "../../artifacts/artifact.ts";
import { MaterialRepository } from "../../materials/material.ts";
import { AgentSession } from "../harness/index.ts";
import { makeAcademicTutorHarness } from "../academic-tutor.ts";
import { makePublicMessageProjector } from "./public-messages.ts";

export interface TutorChatService {
  readonly sendMessage: (
    input: TutorChatRequest,
  ) => Effect.Effect<TutorChatResponse, unknown, LanguageModel.LanguageModel>;
  readonly streamMessage: (
    input: TutorChatRequest,
  ) => Stream.Stream<TutorChatStreamEvent, unknown, LanguageModel.LanguageModel>;
}

export const TutorChatService = Context.Service<TutorChatService>(
  "@proxus/server/agents/academic-tutor/TutorChatService",
);

export const TutorChatServiceLive = Layer.effect(
  TutorChatService,
  Effect.gen(function* () {
    const materialRepository = yield* MaterialRepository;
    const artifactRepository = yield* ArtifactRepository;
    const harness = makeAcademicTutorHarness(materialRepository, artifactRepository);
    const session = AgentSession.make(harness);

    const sessionInput = (input: TutorChatRequest) => ({
      input: input.input,
      messages: input.messages,
      maxSteps: input.maxSteps ?? 8,
    });

    return {
      sendMessage: (input) =>
        session.run(sessionInput(input)).pipe(
          Effect.map((result) => {
            const project = makePublicMessageProjector();
            const messages = result.messages.map(project);
            const newMessages = messages.slice(messages.length - result.newMessages.length);
            const last = [...newMessages].reverse().find((m) => m.role === "assistant");
            return {
              messages,
              newMessages,
              output: last?.role === "assistant" ? last.content : "",
            };
          }),
          Effect.provide(harness.layer),
        ),
      streamMessage: (input) =>
        Stream.suspend(() => {
          const project = makePublicMessageProjector();
          return session.stream(sessionInput(input)).pipe(
            Stream.map((message): TutorChatStreamEvent => ({
              type: "message",
              message: project(message),
            })),
            Stream.concat(Stream.succeed({ type: "done" as const })),
            Stream.catch(() =>
              Stream.succeed({
                type: "error" as const,
                message:
                  "El tutor no ha podido completar el turno. Puedes volver a intentarlo; tu texto se conserva.",
              }),
            ),
            Stream.provide(harness.layer),
          );
        }),
    };
  }),
);
