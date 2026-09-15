import { Config, Data, Effect, Layer, Redacted, Schema, Stream } from "effect";
import {
  AiError,
  LanguageModel,
  Model as AiModel,
  Response
} from "effect/unstable/ai";

/**
 * Fallback model when `GEMINI_MODEL` is not set.
 *
 * This has to be a model Google currently serves. The previous default was
 * `gemini-2.5-flash`, which is no longer served to new API keys: a reviewer who
 * copied `.env.example` and ran the app got a 404 on the very first call, with
 * the raw Google payload as the only clue. A stale default is not a cosmetic
 * problem, it is a broken first run.
 */
const defaultModel = "gemini-3.5-flash-lite";

const FunctionCall = Schema.Struct({
  name: Schema.optional(Schema.String),
  args: Schema.optional(Schema.Record(Schema.String, Schema.Unknown))
});

const GeminiPart = Schema.Struct({
  text: Schema.optional(Schema.String),
  functionCall: Schema.optional(FunctionCall),
  // Thinking models return their reasoning as text parts marked `thought`.
  thought: Schema.optional(Schema.Boolean),
  thoughtSignature: Schema.optional(Schema.String)
});

const GeminiResponse = Schema.Struct({
  candidates: Schema.optional(Schema.Array(Schema.Struct({
    content: Schema.optional(Schema.Struct({
      parts: Schema.optional(Schema.Array(GeminiPart))
    })),
    finishReason: Schema.optional(Schema.String)
  })))
});

type GeminiPart = typeof GeminiPart.Type;

class GeminiConfigError extends Data.TaggedError("GeminiConfigError")<{
  readonly reason: string;
}> {}

const GeminiConfig = Effect.gen(function* () {
  const apiKey = yield* Config.redacted("GOOGLE_GENERATIVE_AI_API_KEY");
  const model = yield* Config.string("GEMINI_MODEL").pipe(
    Config.orElse(() => Config.succeed(defaultModel))
  );

  const apiKeyValue = Redacted.value(apiKey).trim();

  if (apiKeyValue.length === 0) {
    return yield* new GeminiConfigError({ reason: "Missing GOOGLE_GENERATIVE_AI_API_KEY" });
  }

  return {
    apiKey: apiKeyValue,
    model: model.trim().length === 0 ? defaultModel : model.trim()
  };
});

const toAiError = (description: string) =>
  AiError.make({
    module: "GeminiLanguageModel",
    method: "generateText",
    reason: new AiError.UnknownError({ description })
  });

type GeminiContentPart =
  | { readonly text: string }
  | { readonly inlineData: { readonly mimeType: string; readonly data: string } }
  | {
      readonly functionCall: { readonly name: string; readonly args: unknown };
      readonly thoughtSignature?: string;
    }
  | { readonly functionResponse: { readonly name: string; readonly response: Record<string, unknown> } };

interface GeminiTextContent {
  readonly role: "user" | "model";
  readonly parts: readonly GeminiContentPart[];
}

type PromptMessage = LanguageModel.ProviderOptions["prompt"]["content"][number];

/**
 * Placeholder Google documents for function calls that have no signature of
 * their own, such as calls injected into a history or stored before signatures
 * were kept. Gemini 3 models reject a history with an unsigned function call.
 */
const SKIP_SIGNATURE = "skip_thought_signature_validator";

const requiresSignatures = (model: string) => /^gemini-3/.test(model);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const signatureOf = (options: unknown) => {
  const google = isRecord(options) ? options["google"] : undefined;
  const signature = isRecord(google) ? google["thoughtSignature"] : undefined;
  return typeof signature === "string" ? signature : undefined;
};

const messageText = (message: PromptMessage) =>
  messageParts(message, "").flatMap((part) => "text" in part ? [part.text] : []).join("\n");

const messageParts = (message: PromptMessage, model: string): readonly GeminiContentPart[] => {
  if (typeof message.content === "string") {
    return [{ text: message.content }];
  }

  const parts = message.content as unknown as ReadonlyArray<{ readonly type: string } & Record<string, unknown>>;

  return parts.flatMap((part): readonly GeminiContentPart[] => {
    switch (part.type) {
      case "text":
        return [{ text: String(part["text"]) }];
      case "file": {
        const data = fileDataToBase64(part["data"] as string | Uint8Array | URL);
        return data === undefined
          ? []
          : [{ inlineData: { mimeType: String(part["mediaType"]), data } }];
      }
      case "tool-call": {
        // Sent back as the model sent it: a function call, with the thought
        // signature it came with. Writing it as text is what taught models to
        // answer students with tool calls.
        const signature = signatureOf(part["options"]) ?? (requiresSignatures(model) ? SKIP_SIGNATURE : undefined);
        return [{
          functionCall: { name: String(part["name"]), args: isRecord(part["params"]) ? part["params"] : {} },
          ...(signature === undefined ? {} : { thoughtSignature: signature })
        }];
      }
      case "tool-result": {
        const result = part["result"];
        return [{
          functionResponse: {
            name: String(part["name"]),
            response: part["isFailure"] === true ? { error: result } : { result }
          }
        }];
      }
      default:
        // Reasoning and approval parts have no Gemini counterpart in a request.
        return [];
    }
  });
};

const fileDataToBase64 = (data: string | Uint8Array | URL) => {
  if (typeof data !== "string") {
    return undefined;
  }

  const dataUrlMatch = /^data:[^;]+;base64,(.*)$/.exec(data);
  return dataUrlMatch?.[1] ?? data;
};

const promptSystemInstruction = (prompt: LanguageModel.ProviderOptions["prompt"]) => {
  const text = prompt.content
    .filter((message) => message.role === "system")
    .map(messageText)
    .join("\n");

  return text.length === 0
    ? undefined
    : { parts: [{ text }] };
};

/**
 * Conversation contents for Gemini.
 *
 * Tool results travel as a user turn, as Gemini expects, and consecutive turns
 * with the same role are merged: a tool result followed by the rendered pages
 * it produced becomes one user turn instead of two in a row.
 */
export const promptContents = (prompt: LanguageModel.ProviderOptions["prompt"], model: string): readonly GeminiTextContent[] => {
  const contents: { role: "user" | "model"; parts: GeminiContentPart[] }[] = [];

  for (const message of prompt.content) {
    if (message.role === "system") {
      continue;
    }

    const role = message.role === "assistant" ? "model" : "user";
    const parts = messageParts(message, model);
    if (parts.length === 0) {
      continue;
    }

    const last = contents.at(-1);
    if (last !== undefined && last.role === role) {
      last.parts.push(...parts);
    } else {
      contents.push({ role, parts: [...parts] });
    }
  }

  // Gemini rejects a conversation whose first turn is the model's, with a 400.
  // Once tool calls travel as native parts, a history that opens with one (a
  // material injected as an earlier `materials view`) starts on a model turn.
  // Found by the scenario suite: the grounding cases failed with a model error
  // until a user turn was put in front.
  if (contents[0]?.role === "model") {
    contents.unshift({ role: "user", parts: [{ text: "(Contexto previo de la conversación.)" }] });
  }

  return contents;
};

const geminiUrl = (model: string, apiKey: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

const toolParameters = (toolName: string) => {
  switch (toolName) {
    case "load_skill":
      return {
        type: "object",
        properties: {
          name: { type: "string", description: "Skill name to load" }
        },
        required: ["name"]
      };
    case "use_tool":
    case "run_command":
    case "cli":
      return {
        type: "object",
        properties: {
          input: { type: "string", description: "Command input string described by a loaded skill" }
        },
        required: ["input"]
      };
    default:
      return {
        type: "object",
        properties: {
          a: { type: "number", description: "First number" },
          b: { type: "number", description: "Second number" }
        },
        required: ["a", "b"]
      };
  }
};

const toolDeclarations = (tools: LanguageModel.ProviderOptions["tools"]) =>
  tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: toolParameters(tool.name)
  }));

const geminiTools = (tools: LanguageModel.ProviderOptions["tools"]) =>
  tools.length === 0 ? [] : [{ functionDeclarations: toolDeclarations(tools) }];

const toolChoiceConfig = (options: LanguageModel.ProviderOptions) => {
  if (options.tools.length === 0) {
    return undefined;
  }

  // Tools stay declared, because the history holds function calls, but the
  // model is not allowed to call one. Used for the wrap-up answer after the
  // step budget runs out.
  if (options.toolChoice === "none") {
    return { mode: "NONE" };
  }

  if (options.toolChoice === "required") {
    return {
      mode: "ANY",
      allowedFunctionNames: options.tools.map((tool) => tool.name)
    };
  }

  if (typeof options.toolChoice === "object" && "tool" in options.toolChoice) {
    return {
      mode: "ANY",
      allowedFunctionNames: [options.toolChoice.tool]
    };
  }

  if (typeof options.toolChoice === "object" && "oneOf" in options.toolChoice) {
    return options.toolChoice.mode === "required"
      ? {
          mode: "ANY",
          allowedFunctionNames: options.toolChoice.oneOf
        }
      : { mode: "AUTO" };
  }

  return { mode: "AUTO" };
};

const toolConfig = (options: LanguageModel.ProviderOptions) => {
  const functionCallingConfig = toolChoiceConfig(options);

  return functionCallingConfig === undefined
    ? undefined
    : { functionCallingConfig };
};

const requestBody = (options: LanguageModel.ProviderOptions, model: string) => ({
  systemInstruction: promptSystemInstruction(options.prompt),
  contents: promptContents(options.prompt, model),
  tools: geminiTools(options.tools),
  toolConfig: toolConfig(options)
});

const decodeGeminiResponse = (json: unknown) =>
  Schema.decodeUnknownSync(GeminiResponse)(json);

/**
 * Response parts for the agent loop.
 *
 * Three changes from the first version, each one a way the old one lost
 * information. Every function call in the response is returned, not only the
 * first, so a model that asks for two tools in one step gets both. The thought
 * signature is kept on the call so it can be sent back with it. And text parts
 * marked as `thought` are dropped: they are the model's reasoning, not an answer
 * for the student.
 */
export const toResponseParts = (
  parts: ReadonlyArray<GeminiPart>,
  tools: LanguageModel.ProviderOptions["tools"]
) => {
  const functionCalls = parts.filter((part) => part.functionCall?.name !== undefined);

  if (functionCalls.length === 0) {
    return parts.flatMap((part) =>
      part.text === undefined || part.thought === true ? [] : [Response.makePart("text", { text: part.text })]
    );
  }

  const toolNames = new Set(tools.map((tool) => tool.name));

  return functionCalls.map((part) => {
    const name = part.functionCall?.name ?? "";
    const args = part.functionCall?.args ?? {};

    // Models sometimes call a skill by its name as if it were a function.
    const toolCall = toolNames.has(name)
      ? { name, params: args }
      : toolNames.has("load_skill")
        ? { name: "load_skill", params: { name } }
        : { name, params: args };

    if (!toolNames.has(toolCall.name)) {
      const availableTools = tools.map((tool) => tool.name).join(", ");
      throw new Error(`Invalid tool call "${name}". Available tools: ${availableTools}.`);
    }

    return Response.makePart("tool-call", {
      id: `call_${crypto.randomUUID()}`,
      name: toolCall.name,
      params: toolCall.params,
      providerExecuted: false,
      ...(part.thoughtSignature === undefined ? {} : { metadata: { google: { thoughtSignature: part.thoughtSignature } } })
    });
  });
};

export const GeminiLanguageModelLive = Layer.effect(
  LanguageModel.LanguageModel,
  Effect.gen(function* () {
    const config = yield* GeminiConfig;

    return yield* LanguageModel.make({
      generateText: (options) =>
        Effect.tryPromise({
          try: async (signal) => {
            const response = await fetch(geminiUrl(config.model, config.apiKey), {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(requestBody(options, config.model)),
              signal
            });

            if (!response.ok) {
              // Surface the two facts that actually diagnose the failure (status
              // and which model was asked for) instead of only the raw payload.
              // A retired model id and a bad key both arrive here, and they need
              // opposite fixes.
              const body = await response.text();
              throw new Error(
                `Gemini returned ${response.status} for model "${config.model}". `
                + `Check GEMINI_MODEL and GOOGLE_GENERATIVE_AI_API_KEY in your .env. `
                + `Response: ${body}`
              );
            }

            const json = decodeGeminiResponse(await response.json());
            return toResponseParts(json.candidates?.[0]?.content?.parts ?? [], options.tools);
          },
          catch: (cause) => toAiError(cause instanceof Error ? cause.message : String(cause))
        }),
      streamText: () => Stream.empty
    });
  })
).pipe(Layer.orDie);

/**
 * Model name reported by the runtime (logs, `AiModel.ModelName`, traces).
 *
 * `AiModel.make` takes a static string, so before this it always reported
 * `defaultModel` while the actual HTTP call used `GEMINI_MODEL` from config.
 * The two could therefore disagree, which is worse than a cosmetic bug: an eval
 * or a trace would attribute a result to a model that never ran it, and the
 * experiment stops being reproducible. Reading the same variable here keeps the
 * label honest. `GeminiConfig` remains the source of truth for the request.
 */
const reportedModel = process.env["GEMINI_MODEL"]?.trim() || defaultModel;

export const GeminiModel = AiModel.make(
  "google",
  reportedModel,
  GeminiLanguageModelLive
);
