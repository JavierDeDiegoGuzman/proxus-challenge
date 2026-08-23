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
 * WHAT: Verifies that OpenRouter configuration is loaded by Effect and keeps the key redacted.
 *
 * HOW:
 * 1. Installs a deterministic environment-backed ConfigProvider.
 * 2. Parses the adapter configuration.
 * 3. Checks model normalization, timeout parsing, and the redacted secret value.
 */
test("loads OpenRouter configuration through Effect Config", async () => {
  const provider = ConfigProvider.fromEnv({
    env: {
      OPENROUTER_API_KEY: "secret-key",
      OPENROUTER_MODEL: "  test/model  ",
      OPENROUTER_TIMEOUT_MS: "321"
    }
  });

  const config = await Effect.runPromise(OpenRouterConfig.pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, provider)
  ));

  assert.equal(Redacted.value(config.apiKey), "secret-key");
  assert.equal(config.model, "test/model");
  assert.equal(config.timeoutMs, 321);
});

/**
 * WHAT: Verifies a basic model call and the provider-neutral conversation result.
 *
 * HOW:
 * 1. Supplies a deterministic SDK result and records the adapter request.
 * 2. Runs the AgentService with existing conversation history.
 * 3. Checks the selected model, timeout, translated input, and returned messages.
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
    timeoutMs: 500
  });

  const response = await Effect.runPromise(service.run({
    input: "New question",
    messages: [{ role: "assistant", content: "Earlier answer" }],
    instructions: "Tutor clearly."
  }));

  assert.equal(receivedRequest.model, "test/model");
  assert.equal(receivedRequest.instructions, "Tutor clearly.");
  assert.equal(receivedOptions.timeoutMs, 500);
  assert.deepEqual(receivedRequest.input, [
    { role: "assistant", content: "Earlier answer" },
    { role: "user", content: "New question" }
  ]);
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
 * WHAT: Verifies that rejected SDK promises remain typed Effect failures.
 *
 * HOW:
 * 1. Makes the SDK result reject instead of returning model text.
 * 2. Flips the AgentService effect to observe its failure channel.
 * 3. Checks the stable domain error tag and generic public message.
 */
test("maps OpenRouter failures to AgentExecutionError", async () => {
  const service = makeOpenRouterAgentService({
    client: clientWith({
      getText: async () => {
        throw new Error("provider details");
      }
    }),
    model: "test/model",
    timeoutMs: 500
  });

  const error = await Effect.runPromise(Effect.flip(service.run({ input: "Hello" })));

  assert.equal(error._tag, "AgentExecutionError");
  assert.equal(error.message, "The AI agent is unavailable.");
});

/**
 * WHAT: Verifies streaming snapshots and cleanup of a completed SDK stream.
 *
 * HOW:
 * 1. Streams two text deltas from a deterministic SDK result.
 * 2. Collects the provider-neutral user and cumulative assistant messages.
 * 3. Checks that request timeout and cancellation wiring were applied.
 */
test("bridges the OpenRouter text stream to cumulative agent messages", async () => {
  let cancelled = false;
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
      requestSignal = (request as { signal: AbortSignal }).signal;
      requestTimeout = (options as { timeoutMs: unknown }).timeoutMs;
    }),
    model: "test/model",
    timeoutMs: 789
  });

  const messages = await Effect.runPromise(Stream.runCollect(service.stream({
    input: "Hi"
  })));

  assert.deepEqual(Array.from(messages), [
    { role: "user", content: "Hi" },
    { role: "assistant", content: "Hel" },
    { role: "assistant", content: "Hello" }
  ]);
  assert.equal(requestTimeout, 789);
  assert.equal(requestSignal?.aborted, true);
  assert.equal(cancelled, true);
});

/** Verifies that stopping Effect stream consumption cancels the in-flight SDK run. */
test("cancels OpenRouter when stream consumption stops early", async () => {
  let cancelled = false;
  const service = makeOpenRouterAgentService({
    client: clientWith({
      getTextStream: async function* () {
        yield "first";
        await new Promise<never>(() => undefined);
      },
      cancel: async () => {
        cancelled = true;
      }
    }),
    model: "test/model",
    timeoutMs: 500
  });

  await Effect.runPromise(service.stream({ input: "Hi" }).pipe(
    Stream.take(2),
    Stream.runDrain
  ));

  assert.equal(cancelled, true);
});
