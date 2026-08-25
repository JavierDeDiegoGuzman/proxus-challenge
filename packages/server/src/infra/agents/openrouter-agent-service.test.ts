import assert from "node:assert/strict";
import test from "node:test";
import type { OpenRouter } from "@openrouter/agent";
import { ConfigProvider, Effect, Redacted, Stream } from "effect";
import { makeOpenRouterAgentService } from "./openrouter-agent-service.ts";
import { OpenRouterConfig } from "./openrouter-config.ts";

/** Creates an OpenRouter test double while keeping SDK types inside the infrastructure tests. */
function clientWith(
  result: unknown,
  onCall: (request: unknown, options: unknown) => void = () => undefined
): OpenRouter {
  return {
    callModel: (request: unknown, options: unknown) => {
      onCall(request, options);
      return result;
    }
  } as unknown as OpenRouter;
}

/**
 * WHAT: Verifies that the OpenRouter adapter reads all runtime settings through Effect Config,
 * trims the configured model name, defaults reasoning effort, parses the request timeout, and
 * keeps the API key redacted.
 *
 * HOW:
 * 1. Creates an isolated ConfigProvider with a secret key, a whitespace-padded model, and a
 *    numeric timeout while omitting reasoning effort so the test never depends on process state.
 * 2. Evaluates OpenRouterConfig with that provider through the Effect runtime.
 * 3. Unwraps the key only inside the assertion and verifies that its original value was retained.
 * 4. Verifies the normalized model, default medium reasoning, and parsed 321 ms timeout.
 */
test("loads OpenRouter configuration through Effect Config", async () => {
  // The isolated provider proves the config is read by Effect rather than process.env directly.
  const provider = ConfigProvider.fromEnv({
    env: {
      TYPESCRIPT_BACKEND_OPENROUTER_API_KEY: "secret-key",
      TYPESCRIPT_BACKEND_OPENROUTER_MODEL: "  test/model  ",
      TYPESCRIPT_BACKEND_OPENROUTER_TIMEOUT_MS: "321"
    }
  });

  const config = await Effect.runPromise(OpenRouterConfig.pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, provider)
  ));

  assert.equal(Redacted.value(config.apiKey), "secret-key");
  assert.equal(config.model, "test/model");
  assert.equal(config.reasoningEffort, "medium");
  assert.equal(config.timeoutMs, 321);
});

/**
 * WHAT: Verifies that AgentService translates a provider-neutral conversation into one bounded
 * OpenRouter request and reconstructs the provider-neutral response without SDK objects.
 *
 * HOW:
 * 1. Creates an OpenRouter test double that records the request/options and returns "New answer".
 * 2. Runs AgentService with one previous assistant message, a new user question, and tutor
 *    instructions.
 * 3. Verifies that the adapter sends the configured model, medium reasoning, low temperature,
 *    instructions, and 500 ms timeout.
 * 4. Verifies that prior history precedes the new user message in the OpenRouter input.
 * 5. Verifies that output, newMessages, and complete messages contain only domain message shapes
 *    and preserve the expected conversation order.
 */
test("executes a basic OpenRouter model request", async () => {
  let receivedRequest: Record<string, unknown> = {};
  let receivedOptions: Record<string, unknown> = {};
  const client = clientWith({
    getText: async () => "New answer"
  }, (request, options) => {
    receivedRequest = request as Record<string, unknown>;
    receivedOptions = options as Record<string, unknown>;
  });
  const service = makeOpenRouterAgentService({
    client,
    model: "test/model",
    reasoningEffort: "medium",
    timeoutMs: 500
  });

  const response = await Effect.runPromise(service.run({
    input: "New question",
    messages: [{ role: "assistant", content: "Earlier answer" }],
    instructions: "Tutor clearly."
  }));

  // These assertions cover the provider boundary independently from the returned domain result.
  assert.equal(receivedRequest.model, "test/model");
  assert.deepEqual(receivedRequest.reasoning, { effort: "medium" });
  assert.equal(receivedRequest.temperature, 0.1);
  assert.equal(receivedRequest.instructions, "Tutor clearly.");
  assert.equal(receivedRequest.tools, undefined);
  assert.equal(receivedOptions.timeoutMs, 500);
  assert.deepEqual(receivedRequest.input, [
    { role: "assistant", content: "Earlier answer" },
    { role: "user", content: "New question" }
  ]);
  // The service must not expose the captured OpenRouter request or any other SDK-specific value.
  assert.deepEqual(response, {
    output: "New answer",
    newMessages: [
      { role: "user", content: "New question" },
      { role: "assistant", content: "New answer" }
    ],
    messages: [
      { role: "assistant", content: "Earlier answer" },
      { role: "user", content: "New question" },
      { role: "assistant", content: "New answer" }
    ]
  });
});

/**
 * WHAT: Verifies that the provider-neutral web-search capability is translated into the current
 * OpenRouter server tool with Perplexity while ordinary requests remain independent from SDK
 * tool types.
 *
 * HOW:
 * 1. Creates an OpenRouter test double that captures one model request and returns a fixed answer.
 * 2. Executes AgentService.run with only the domain-level "web-search" tool name.
 * 3. Reads the captured infrastructure request without exposing it through the service response.
 * 4. Verifies that the adapter registered exactly one openrouter:web_search server tool configured
 *    to use the Perplexity search engine.
 */
test("maps the approved web-search tool at the OpenRouter boundary", async () => {
  let receivedRequest: Record<string, unknown> = {};
  const service = makeOpenRouterAgentService({
    client: clientWith({ getText: async () => "Grounded answer" }, (request) => {
      receivedRequest = request as Record<string, unknown>;
    }),
    model: "test/model",
    reasoningEffort: "medium",
    timeoutMs: 500
  });

  await Effect.runPromise(service.run({
    input: "Find an external reference",
    tools: ["web-search"]
  }));

  assert.deepEqual(receivedRequest.tools, [{
    _brand: "server-tool",
    config: {
      type: "openrouter:web_search",
      parameters: { engine: "perplexity" }
    }
  }]);
});

/**
 * WHAT: Verifies that a rejected OpenRouter model call fails through Effect with the stable
 * AgentExecutionError type and does not expose the provider's diagnostic text as its message.
 *
 * HOW:
 * 1. Creates an OpenRouter result whose getText promise rejects with "provider details".
 * 2. Executes a basic AgentService request and flips the Effect to inspect the typed failure.
 * 3. Verifies the AgentExecutionError tag so callers can handle the failure deterministically.
 * 4. Verifies the generic unavailable message so infrastructure details are not surfaced.
 */
test("maps OpenRouter failures to AgentExecutionError", async () => {
  const service = makeOpenRouterAgentService({
    client: clientWith({
      getText: async () => {
        throw new Error("provider details");
      }
    }),
    model: "test/model",
    reasoningEffort: "medium",
    timeoutMs: 500
  });

  // Effect.flip exposes the typed failure as a success value without weakening the service API.
  const error = await Effect.runPromise(Effect.flip(service.run({ input: "Hello" })));

  assert.equal(error._tag, "AgentExecutionError");
  assert.equal(error.message, "The AI agent is unavailable.");
});

/**
 * WHAT: Verifies that OpenRouter text deltas become cumulative provider-neutral assistant
 * snapshots and that normal stream completion releases the SDK request resources.
 *
 * HOW:
 * 1. Creates an SDK stream that emits "Hel" and then "lo", plus a cancel spy.
 * 2. Records medium reasoning, low temperature, AbortSignal, and request options passed to
 *    OpenRouter.
 * 3. Collects AgentService.stream for the user input "Hi".
 * 4. Verifies the exact event sequence: user "Hi", assistant "Hel", assistant "Hello".
 * 5. Verifies the configured 789 ms timeout and that cleanup aborts the signal and calls cancel.
 */
test("bridges the OpenRouter text stream to cumulative agent messages", async () => {
  let cancelled = false;
  let requestReasoning: unknown;
  let requestTemperature: unknown;
  let requestSignal: AbortSignal | undefined;
  let requestTimeout: unknown;
  const service = makeOpenRouterAgentService({
    client: clientWith({
      getTextStream: async function* () {
        yield "Hel";
        yield "lo";
      },
      cancel: async () => {
        cancelled = true;
      }
    }, (request, options) => {
      requestReasoning = (request as { reasoning: unknown }).reasoning;
      requestTemperature = (request as { temperature: unknown }).temperature;
      requestSignal = (request as { signal: AbortSignal }).signal;
      requestTimeout = (options as { timeoutMs: unknown }).timeoutMs;
    }),
    model: "test/model",
    reasoningEffort: "medium",
    timeoutMs: 789
  });

  const messages = await Effect.runPromise(Stream.runCollect(service.stream({
    input: "Hi"
  })));

  // Each assistant event is the latest full snapshot, not a provider-specific raw delta.
  assert.deepEqual(Array.from(messages), [
    { role: "user", content: "Hi" },
    { role: "assistant", content: "Hel" },
    { role: "assistant", content: "Hello" }
  ]);
  assert.deepEqual(requestReasoning, { effort: "medium" });
  assert.equal(requestTemperature, 0.1);
  assert.equal(requestTimeout, 789);
  assert.equal(requestSignal?.aborted, true);
  assert.equal(cancelled, true);
});

/**
 * WHAT: Verifies that stopping Effect stream consumption cancels an OpenRouter run even when the
 * provider is stalled while producing the next text chunk.
 *
 * HOW:
 * 1. Creates an SDK stream that emits "first" and then waits forever before another chunk.
 * 2. Adds a cancel spy to the SDK result.
 * 3. Consumes exactly two domain events: the initial user message and first assistant snapshot.
 * 4. Lets Stream.take close the Effect stream while the provider iterator is still pending.
 * 5. Verifies that adapter finalization calls cancel instead of waiting indefinitely.
 */
test("cancels OpenRouter when stream consumption stops early", async () => {
  let cancelled = false;
  const service = makeOpenRouterAgentService({
    client: clientWith({
      getTextStream: async function* () {
        yield "first";
        // Simulate a provider that never produces the next chunk unless the run is cancelled.
        await new Promise<never>(() => undefined);
      },
      cancel: async () => {
        cancelled = true;
      }
    }),
    model: "test/model",
    reasoningEffort: "medium",
    timeoutMs: 500
  });

  await Effect.runPromise(service.stream({ input: "Hi" }).pipe(
    Stream.take(2),
    Stream.runDrain
  ));

  assert.equal(cancelled, true);
});
