import { Config, Effect, Layer } from "effect";
import { Model as AiModel } from "effect/unstable/ai";
import { FetchHttpClient } from "effect/unstable/http";
import {
  OpenRouterClient,
  OpenRouterLanguageModel
} from "@effect/ai-openrouter";

const defaultModel = "openrouter/free";

const OpenRouterClientLive = OpenRouterClient.layerConfig({
  apiKey: Config.redacted("OPENROUTER_API_KEY")
}).pipe(
  Layer.provide(FetchHttpClient.layer)
);

/** Provides the OpenRouter language model configured for the server process. */
export const OpenRouterModel = Layer.unwrap(
  Effect.gen(function* () {
    const configuredModel = yield* Config.string("OPENROUTER_MODEL").pipe(
      Config.orElse(() => Config.succeed(defaultModel))
    );
    const model = configuredModel.trim() || defaultModel;

    // The beta adapter reports "openai" metadata, so register the actual gateway explicitly.
    return AiModel.make(
      "openrouter",
      model,
      OpenRouterLanguageModel.layer({ model })
    );
  })
).pipe(
  Layer.provide(OpenRouterClientLive),
  Layer.orDie
);
