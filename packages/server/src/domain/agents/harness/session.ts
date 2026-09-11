import { Data, Effect, Queue, Schema, Stream } from "effect";
import { AgentStepBudget, MAX_AGENT_STEPS } from "@proxus/shared";
import { LanguageModel, Prompt, Tool } from "effect/unstable/ai";
import type { AgentHarness, AgentToolkit } from "./harness.ts";
import { isMaterialPageImages } from "../../materials/material.ts";
import { AgentMessage, type AgentMessage as AgentMessageType } from "./message.ts";

export class AgentExecutionError extends Data.TaggedError("AgentExecutionError")<{
  readonly message: string;
}> {}

export interface AgentSessionRunOptions {
  readonly maxSteps?: number;
}

export interface AgentSessionRunInput extends AgentSessionRunOptions {
  readonly input: string;
  readonly messages?: readonly AgentMessageType[];
}

export interface AgentSessionRunResult {
  readonly output: string;
  readonly newMessages: readonly AgentMessageType[];
  readonly messages: readonly AgentMessageType[];
}

export interface AgentSession {
  readonly run: (
    input: AgentSessionRunInput,
  ) => Effect.Effect<
    AgentSessionRunResult,
    unknown,
    LanguageModel.LanguageModel | Tool.HandlersFor<AgentToolkit["tools"]>
  >;
  readonly stream: (
    input: AgentSessionRunInput,
  ) => Stream.Stream<
    AgentMessageType,
    unknown,
    LanguageModel.LanguageModel | Tool.HandlersFor<AgentToolkit["tools"]>
  >;
}

export const AgentSession = {
  make: (harness: AgentHarness): AgentSession => ({
    run: (input) => run(harness, input),
    stream: (input) => stream(harness, input),
  }),
  run,
  stream,
};

function run(
  harness: AgentHarness,
  input: AgentSessionRunInput,
): Effect.Effect<
  AgentSessionRunResult,
  unknown,
  LanguageModel.LanguageModel | Tool.HandlersFor<AgentToolkit["tools"]>
> {
  return execute(harness, input, () => Effect.void);
}

function stream(
  harness: AgentHarness,
  input: AgentSessionRunInput,
): Stream.Stream<
  AgentMessageType,
  unknown,
  LanguageModel.LanguageModel | Tool.HandlersFor<AgentToolkit["tools"]>
> {
  return Stream.callback<
    AgentMessageType,
    unknown,
    LanguageModel.LanguageModel | Tool.HandlersFor<AgentToolkit["tools"]>
  >((queue) =>
    execute(harness, input, (message) => Queue.offer(queue, message).pipe(Effect.asVoid)).pipe(
      Effect.andThen(Queue.end(queue)),
      Effect.matchCauseEffect({
        onFailure: (cause) => Queue.failCause(queue, cause),
        onSuccess: () => Effect.void,
      }),
    ),
  );
}

function execute(
  harness: AgentHarness,
  input: AgentSessionRunInput,
  emit: (message: AgentMessageType) => Effect.Effect<void>,
): Effect.Effect<
  AgentSessionRunResult,
  unknown,
  LanguageModel.LanguageModel | Tool.HandlersFor<AgentToolkit["tools"]>
> {
  return Effect.gen(function* () {
    const maxSteps = yield* Schema.decodeUnknownEffect(AgentStepBudget)(
      input.maxSteps ?? MAX_AGENT_STEPS,
    );
    const toolkit = yield* harness.toolkit;
    const previousMessages = input.messages ?? [];
    const newMessages: AgentMessageType[] = [];
    const allMessages = () => [...previousMessages, ...newMessages] as const;
    const appendMessage = (message: AgentMessageType): Effect.Effect<void> =>
      Effect.gen(function* () {
        newMessages.push(message);
        yield* emit(message);
      });

    yield* appendMessage(AgentMessage.user(input.input));

    for (let step = 0; step < maxSteps; step++) {
      const prompt = renderPrompt(harness.systemPrompt, allMessages());
      const response: LanguageModel.GenerateTextResponse<AgentToolkit["tools"]> =
        yield* LanguageModel.generateText({
          prompt,
          toolkit,
          toolChoice: "auto" as const,
        }).pipe(Effect.timeout("60 seconds"));

      for (const toolCall of response.toolCalls) {
        yield* appendMessage(AgentMessage.toolCall(toolCall.name, toolCall.params));
      }

      for (const toolResult of response.toolResults) {
        yield* appendMessage(
          AgentMessage.toolResult(toolResult.name, toolResult.result, toolResult.isFailure),
        );
      }

      if (response.toolResults.length === 0) {
        if (response.text.trim().length === 0)
          return yield* new AgentExecutionError({
            message: "El modelo no ha devuelto una respuesta.",
          });
        const output = response.text;
        yield* appendMessage(AgentMessage.assistant(output));
        return {
          output,
          newMessages,
          messages: allMessages(),
        };
      }
    }
    return yield* new AgentExecutionError({
      message: "Se ha alcanzado el límite de pasos del tutor.",
    });
  }).pipe(Effect.timeout("180 seconds"));
}

const renderPrompt = (
  systemPrompt: string,
  messages: readonly AgentMessageType[],
): readonly Prompt.MessageEncoded[] => [
  {
    role: "system",
    content: systemPrompt,
  },
  ...messages.map(renderMessage),
];

const renderMessage = (message: AgentMessageType): Prompt.MessageEncoded => {
  switch (message.role) {
    case "user":
      return {
        role: "user",
        content: message.content,
      };
    case "assistant":
      return {
        role: "assistant",
        content: message.content,
      };
    case "tool-call":
      return {
        role: "assistant",
        content: `Tool call ${message.name}: ${JSON.stringify(message.input)}`,
      };
    case "tool-result":
      if (!message.isFailure && isMaterialPageImages(message.result)) {
        const result = message.result;
        return {
          role: "user",
          content: [
            {
              type: "text",
              text: `Tool result ${message.name}: rendered pages ${result.pages.map((page) => page.page).join(", ")} from ${result.material.title}.`,
            },
            ...result.pages.map((page) => ({
              type: "file" as const,
              mediaType: page.mediaType,
              data: page.data,
              fileName: `${result.material.id}-page-${page.page}.png`,
            })),
          ],
        };
      }

      return {
        role: "user",
        content: `Tool result ${message.name}${message.isFailure ? " failure" : ""}: ${formatToolResult(message.result)}`,
      };
  }
};

const formatToolResult = (result: unknown) => {
  if (typeof result === "string") {
    return result;
  }

  try {
    return JSON.stringify(result);
  } catch {
    return String(result);
  }
};
