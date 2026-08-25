import type { AgentMessage } from "@proxus/shared";
import {
  OpenRouter,
  fromChatMessages,
  serverTool,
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
import {
  OpenRouterConfig,
  type OpenRouterReasoningEffort
} from "./openrouter-config.ts";

interface OpenRouterAgentServiceOptions {
  readonly client: OpenRouter;
  readonly model: string;
  readonly reasoningEffort: OpenRouterReasoningEffort;
  readonly timeoutMs: number;
}

const LLM_TEMPERATURE = 0.1;

/** Wraps an OpenRouter or stream failure in the provider-neutral Effect error type. */
const executionError = (cause: unknown) => new AgentExecutionError({ cause });

/** Converts persisted provider-neutral history and the new user input into OpenRouter items. */
function toOpenRouterInput(messages: readonly AgentMessage[], input: string) {
  const history: ChatMessages[] = messages.map((message): ChatMessages => ({
    role: message.role,
    content: message.content
  }));

  // The SDK declaration widens this result to InputsUnion, although array input always maps to items.
  return fromChatMessages([
    ...history,
    { role: "user", content: input }
  ]) as Item[];
}

/** Translates approved provider-neutral tools into OpenRouter server-tool definitions. */
function toOpenRouterTools(tools: NonNullable<AgentRequest["tools"]>) {
  return tools.map((tool) => {
    switch (tool) {
      case "web-search":
        return serverTool({
          type: "openrouter:web_search",
          parameters: { engine: "perplexity" }
        });
    }
  });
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
            reasoning: { effort: options.reasoningEffort },
            temperature: LLM_TEMPERATURE,
            input: toOpenRouterInput(request.messages ?? [], request.input),
            instructions: request.instructions,
            ...(request.tools === undefined ? {} : { tools: toOpenRouterTools(request.tools) }),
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
          reasoning: { effort: options.reasoningEffort },
          temperature: LLM_TEMPERATURE,
          input: toOpenRouterInput(request.messages ?? [], request.input),
          instructions: request.instructions,
          ...(request.tools === undefined ? {} : { tools: toOpenRouterTools(request.tools) }),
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
      reasoningEffort: config.reasoningEffort,
      timeoutMs: config.timeoutMs
    });
  })
);
