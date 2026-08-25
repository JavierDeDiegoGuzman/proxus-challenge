import { Config } from "effect";

const defaultModel = "openrouter/free";
const defaultReasoningEffort = "medium";
const defaultTimeoutMs = 120_000;

export type OpenRouterReasoningEffort =
  | "none"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";

/** Reads the secret, model, reasoning effort, and timeout used by the OpenRouter adapter. */
export const OpenRouterConfig = Config.all({
  apiKey: Config.redacted("TYPESCRIPT_BACKEND_OPENROUTER_API_KEY"),
  model: Config.string("TYPESCRIPT_BACKEND_OPENROUTER_MODEL").pipe(
    Config.withDefault(defaultModel),
    Config.map((model) => model.trim() || defaultModel)
  ),
  reasoningEffort: Config.literals(
    ["none", "minimal", "low", "medium", "high", "xhigh", "max"],
    "TYPESCRIPT_BACKEND_OPENROUTER_REASONING_EFFORT"
  ).pipe(Config.withDefault(defaultReasoningEffort)),
  timeoutMs: Config.number("TYPESCRIPT_BACKEND_OPENROUTER_TIMEOUT_MS").pipe(
    Config.withDefault(defaultTimeoutMs)
  )
});
