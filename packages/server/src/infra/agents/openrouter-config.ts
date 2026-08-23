import { Config } from "effect";

const defaultModel = "openrouter/free";
const defaultTimeoutMs = 120_000;

/** Reads the secret, model, and request timeout used only by the OpenRouter adapter. */
export const OpenRouterConfig = Config.all({
  apiKey: Config.redacted("OPENROUTER_API_KEY"),
  model: Config.string("OPENROUTER_MODEL").pipe(
    Config.withDefault(defaultModel),
    Config.map((model) => model.trim() || defaultModel)
  ),
  timeoutMs: Config.number("OPENROUTER_TIMEOUT_MS").pipe(
    Config.withDefault(defaultTimeoutMs)
  )
});
