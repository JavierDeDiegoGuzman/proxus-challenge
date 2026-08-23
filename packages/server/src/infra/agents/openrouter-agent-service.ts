import type { AgentMessage } from "@proxus/shared";
import {
  OpenRouter,
  fromChatMessages,
  type ChatMessages,
  type Item
} from "@openrouter/agent";
import { Effect, Layer, Queue, Redacted, Stream } from "effect";
import {
  AgentExecutionError,
  AgentService,
  type AgentRequest,
  type AgentResponse,
  type AgentService as AgentServiceType
} from "../../domain/agents/agent-service.ts";
import { OpenRouterConfig } from "./openrouter-config.ts";

interface OpenRouterAgentServiceOptions {
  readonly client: OpenRouter;
  readonly model: string;
  readonly timeoutMs: number;
}

/** Wraps an OpenRouter or stream failure in the provider-neutral Effect error type. */
const executionError = (cause: unknown) => new AgentExecutionError({ cause });

/** Converts persisted provider-neutral history and the new user input into OpenRouter items. */
function toOpenRouterInput(messages: readonly AgentMessage[], input: string) {
  const history: ChatMessages[] = messages.map((message): ChatMessages => {
    switch (message.role) {
      case "user":
      case "assistant":
        return { role: message.role, content: message.content };
      case "tool-call":
        return {
          role: "user",
          content: `Tool call ${message.name}: ${formatUnknown(message.input)}`
        };
      case "tool-result":
        return {
          role: "user",
          content: `Tool result ${message.name}${message.isFailure ? " failure" : ""}: ${formatUnknown(message.result)}`
        };
    }
  });

  // The SDK declaration widens this result to InputsUnion, although array input always maps to items.
  return fromChatMessages([
    ...history,
    { role: "user", content: input }
  ]) as Item[];
}

/** Serializes legacy tool history without leaking SDK-specific message types into the domain. */
function formatUnknown(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** Streams cumulative assistant-message snapshots and cancels the SDK run when consumption stops. */
function streamMessages(
  options: OpenRouterAgentServiceOptions,
  request: AgentRequest
): Stream.Stream<AgentMessage, AgentExecutionError> {
  return Stream.callback<AgentMessage, AgentExecutionError>((queue) => Effect.gen(function* () {
    yield* Queue.offer(queue, { role: "user", content: request.input });

    yield* Effect.acquireUseRelease(
      Effect.try({
        try: () => {
          const controller = new AbortController();
          const result = options.client.callModel({
            model: options.model,
            input: toOpenRouterInput(request.messages ?? [], request.input),
            instructions: request.instructions,
            signal: controller.signal
          }, { timeoutMs: options.timeoutMs });

          return {
            controller,
            result,
            iterator: result.getTextStream()
          };
        },
        catch: executionError
      }),
      ({ controller, iterator }) => Effect.gen(function* () {
        let output = "";
        let emitted = false;

        while (true) {
          const next = yield* Effect.tryPromise({
            try: (signal) => {
              // Link Effect interruption to the SDK request while the iterator promise is pending.
              const abort = () => controller.abort(signal.reason);
              signal.addEventListener("abort", abort, { once: true });

              return iterator.next().finally(() => {
                signal.removeEventListener("abort", abort);
              });
            },
            catch: executionError
          });

          if (next.done) {
            break;
          }

          output += next.value;
          emitted = true;
          yield* Queue.offer(queue, { role: "assistant", content: output });
        }

        if (!emitted) {
          yield* Queue.offer(queue, { role: "assistant", content: output });
        }
      }),
      ({ controller, iterator, result }) => Effect.sync(() => {
        // Abort synchronously, then start cleanup without waiting on a stalled provider iterator.
        controller.abort();
        void result.cancel().catch(() => undefined);
        void iterator.return?.().catch(() => undefined);
      })
    );
  }).pipe(
    Effect.andThen(Queue.end(queue)),
    Effect.matchCauseEffect({
      onFailure: (cause) => Queue.failCause(queue, cause),
      onSuccess: () => Effect.void
    })
  ));
}

/** Creates the provider adapter with an injectable OpenRouter client for deterministic tests. */
export function makeOpenRouterAgentService(
  options: OpenRouterAgentServiceOptions
): AgentServiceType {
  return {
    run: (request): Effect.Effect<AgentResponse, AgentExecutionError> => Effect.tryPromise({
      try: async (signal) => {
        const userMessage = { role: "user" as const, content: request.input };
        const result = options.client.callModel({
          model: options.model,
          input: toOpenRouterInput(request.messages ?? [], request.input),
          instructions: request.instructions,
          signal
        }, { timeoutMs: options.timeoutMs });
        const output = await result.getText();
        const assistantMessage = { role: "assistant" as const, content: output };
        const newMessages = [userMessage, assistantMessage];

        return {
          output,
          newMessages,
          messages: [...(request.messages ?? []), ...newMessages]
        };
      },
      catch: executionError
    }),
    stream: (request) => streamMessages(options, request)
  };
}

export const OpenRouterAgentServiceLive = Layer.effect(
  AgentService,
  Effect.gen(function* () {
    const config = yield* OpenRouterConfig;

    return makeOpenRouterAgentService({
      client: new OpenRouter({ apiKey: Redacted.value(config.apiKey) }),
      model: config.model,
      timeoutMs: config.timeoutMs
    });
  })
);
