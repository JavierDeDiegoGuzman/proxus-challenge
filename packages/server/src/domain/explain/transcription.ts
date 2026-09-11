import { Config, Context, Data, Effect, Layer, Redacted, Schema } from "effect";
import { TranscribeAudioInput } from "@proxus/shared";

export class TranscriptionError extends Data.TaggedError("TranscriptionError")<{
  readonly message: string;
}> {}
export interface TranscriptionService {
  readonly transcribe: (
    input: unknown,
  ) => Effect.Effect<{ transcript: string }, TranscriptionError>;
}
export const TranscriptionService = Context.Service<TranscriptionService>("TranscriptionService");

const googleError = (stage: "upload" | "transcription", response: Response) =>
  Effect.gen(function* () {
    const detail = yield* Effect.tryPromise({
      try: () => response.text().catch(() => ""),
      catch: () =>
        new TranscriptionError({
          message: "No se ha podido leer el diagnóstico de Gemini.",
        }),
    });
    const diagnostic = detail || response.statusText || "Sin detalle devuelto por Google.";
    console.error(`[Gemini transcription] ${stage} failed (${response.status}): ${diagnostic}`);
    return yield* new TranscriptionError({
      message: `Gemini no ha podido completar la ${stage === "upload" ? "subida del audio" : "transcripción"} (${response.status}): ${diagnostic}`,
    });
  });

const retryableStatus = (status: number) => status === 408 || status === 429 || status >= 500;

const generateTranscription = (apiKey: string, fileUri: string, mimeType: string) =>
  Effect.tryPromise({
    try: async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const response = await fetch(
          "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-transcribe:generateContent",
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-goog-api-key": apiKey,
            },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      fileData: {
                        fileUri,
                        mimeType,
                      },
                    },
                  ],
                },
              ],
            }),
          },
        );
        if (response.ok || !retryableStatus(response.status) || attempt === 2) return response;
        const delay = 1_000 * 2 ** attempt + Math.round(Math.random() * 250);
        const diagnostic = await response
          .clone()
          .text()
          .catch(() => "");
        console.warn(
          `[Gemini transcription] transient HTTP ${response.status}; retrying in ${delay}ms`,
          diagnostic,
        );
        await new Promise<void>((resolve) => setTimeout(resolve, delay));
      }
      throw new Error("No se ha podido iniciar la transcripción.");
    },
    catch: (cause) => {
      console.error("[Gemini transcription] generateContent request failed", cause);
      return new TranscriptionError({
        message: `No se ha podido solicitar la transcripción: ${String(cause)}`,
      });
    },
  });

export const GeminiTranscriptionLive = Layer.effect(
  TranscriptionService,
  Effect.gen(function* () {
    const apiKey = Redacted.value(yield* Config.redacted("GOOGLE_GENERATIVE_AI_API_KEY"));
    return {
      transcribe: (input: unknown) =>
        Effect.gen(function* () {
          const audio = yield* Schema.decodeUnknownEffect(TranscribeAudioInput)(input).pipe(
            Effect.mapError(
              () =>
                new TranscriptionError({
                  message: "El audio no tiene un formato o tamaño válido.",
                }),
            ),
          );
          const bytes = Buffer.from(audio.audioBase64, "base64");
          if (bytes.byteLength === 0)
            return yield* new TranscriptionError({
              message: "El audio no contiene datos válidos.",
            });
          const uploadStart = yield* Effect.tryPromise({
            try: () =>
              fetch("https://generativelanguage.googleapis.com/upload/v1beta/files", {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  "x-goog-api-key": apiKey,
                  "x-goog-upload-command": "start",
                  "x-goog-upload-header-content-length": String(bytes.byteLength),
                  "x-goog-upload-header-content-type": audio.mimeType,
                  "x-goog-upload-protocol": "resumable",
                },
                body: JSON.stringify({
                  file: { display_name: "socrates-recording" },
                }),
              }),
            catch: (cause) => {
              console.error("[Gemini transcription] upload request failed", cause);
              return new TranscriptionError({
                message: `No se ha podido iniciar la subida del audio: ${String(cause)}`,
              });
            },
          });
          if (!uploadStart.ok) return yield* googleError("upload", uploadStart);
          const uploadUrl = uploadStart.headers.get("x-goog-upload-url");
          if (!uploadUrl) {
            console.error("[Gemini transcription] upload start response omitted x-goog-upload-url");
            return yield* new TranscriptionError({
              message: "Gemini no ha devuelto la URL de subida del audio.",
            });
          }
          const upload = yield* Effect.tryPromise({
            try: () =>
              fetch(uploadUrl, {
                method: "POST",
                headers: {
                  "content-length": String(bytes.byteLength),
                  "content-type": audio.mimeType,
                  "x-goog-upload-command": "upload, finalize",
                  "x-goog-upload-offset": "0",
                },
                body: bytes,
              }),
            catch: (cause) => {
              console.error("[Gemini transcription] upload bytes request failed", cause);
              return new TranscriptionError({
                message: `No se ha podido subir el audio: ${String(cause)}`,
              });
            },
          });
          if (!upload.ok) return yield* googleError("upload", upload);
          const uploaded = yield* Effect.tryPromise({
            try: () =>
              upload.json() as Promise<{
                file?: { uri?: string };
              }>,
            catch: (cause) => {
              console.error("[Gemini transcription] upload response was not JSON", cause);
              return new TranscriptionError({
                message: "Gemini ha devuelto una respuesta de subida inválida.",
              });
            },
          });
          const fileUri = uploaded.file?.uri;
          if (!fileUri) {
            console.error("[Gemini transcription] upload response omitted file.uri", uploaded);
            return yield* new TranscriptionError({
              message: "Gemini no ha devuelto el identificador del audio subido.",
            });
          }
          const response = yield* generateTranscription(apiKey, fileUri, audio.mimeType);
          if (!response.ok) return yield* googleError("transcription", response);
          const body = yield* Effect.tryPromise({
            try: () =>
              response.json() as Promise<{
                candidates?: Array<{
                  content?: {
                    parts?: Array<{
                      text?: string;
                      audioTranscription?: { text?: string };
                    }>;
                  };
                }>;
              }>,
            catch: () =>
              new TranscriptionError({
                message: "El transcriptor devolvió una respuesta inválida.",
              }),
          });
          const transcript =
            body.candidates?.[0]?.content?.parts
              ?.map((part) => part.text ?? part.audioTranscription?.text ?? "")
              .join("")
              .trim() ?? "";
          if (!transcript) {
            console.error(
              "[Gemini transcription] response did not contain transcript",
              JSON.stringify(body),
            );
            return yield* new TranscriptionError({
              message: "No hemos detectado una explicación. Puedes volver a grabar.",
            });
          }
          return { transcript };
        }),
    };
  }),
);
