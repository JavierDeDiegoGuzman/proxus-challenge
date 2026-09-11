import assert from "node:assert/strict";
import { test } from "node:test";
import { Effect } from "effect";
import {
  GeminiTranscriptionLive,
  TranscriptionService,
} from "../src/domain/explain/transcription.ts";

test("la transcripción sube el audio a Files API antes de llamar al modelo", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = "test-api-key";
  globalThis.fetch = (async (input, init) => {
    calls.push({ url: String(input), init });
    if (calls.length === 1)
      return new Response(null, {
        status: 200,
        headers: { "x-goog-upload-url": "https://upload.example.test/session" },
      });
    if (calls.length === 2)
      return Response.json({ file: { uri: "https://files.example.test/audio-1" } });
    return Response.json({
      candidates: [
        {
          content: {
            parts: [{ audioTranscription: { text: "Hola, esta es una prueba." } }],
          },
        },
      ],
    });
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = originalApiKey;
  });

  const service = await Effect.runPromise(
    Effect.service(TranscriptionService).pipe(Effect.provide(GeminiTranscriptionLive)),
  );
  const transcript = await Effect.runPromise(
    service.transcribe({
      audioBase64: Buffer.from("audio de prueba").toString("base64"),
      mimeType: "audio/webm",
    }),
  );

  assert.deepEqual(transcript, { transcript: "Hola, esta es una prueba." });
  assert.equal(calls.length, 3);
  assert.equal(calls[0]?.url, "https://generativelanguage.googleapis.com/upload/v1beta/files");
  assert.equal(calls[1]?.url, "https://upload.example.test/session");
  assert.equal(
    calls[2]?.url,
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-transcribe:generateContent",
  );
  assert.deepEqual(JSON.parse(String(calls[2]?.init?.body)), {
    contents: [
      {
        parts: [
          {
            fileData: {
              fileUri: "https://files.example.test/audio-1",
              mimeType: "audio/webm",
            },
          },
        ],
      },
    ],
  });
});
