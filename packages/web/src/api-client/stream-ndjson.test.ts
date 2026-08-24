import assert from "node:assert/strict";
import test from "node:test";
import { StreamRequestError, streamNdjson } from "./stream-ndjson.ts";

/**
 * WHAT: Verifies that the browser NDJSON client reconstructs records split across arbitrary
 * network chunks and yields each decoded event as soon as its newline arrives.
 *
 * HOW:
 * 1. Creates a fetch double whose ReadableStream splits the first JSON event across two chunks.
 * 2. Returns a second complete done event in the final chunk with the NDJSON content type.
 * 3. Consumes streamNdjson using JSON.parse as the deterministic event decoder.
 * 4. Verifies the backend URL and the exact ordered output and done records.
 */
test("decodes fragmented NDJSON response records", async () => {
  let requestedUrl = "";
  const fetchImplementation = (async (input) => {
    requestedUrl = String(input);
    const encoder = new TextEncoder();
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('{"type":"output","out'));
        controller.enqueue(encoder.encode('put":"Partial"}\n{"type":"done"}\n'));
        controller.close();
      }
    }), {
      status: 200,
      headers: { "content-type": "application/x-ndjson" }
    });
  }) as typeof fetch;
  const events: unknown[] = [];

  for await (const event of streamNdjson({
    path: "/api/tasks",
    payload: { task: "summarize" },
    decode: JSON.parse,
    fetchImplementation
  })) {
    events.push(event);
  }

  assert.equal(requestedUrl, "http://localhost:3000/api/tasks");
  assert.deepEqual(events, [
    { type: "output", output: "Partial" },
    { type: "done" }
  ]);
});

/**
 * WHAT: Verifies that a structured backend rejection becomes a safe StreamRequestError before any
 * NDJSON records are consumed.
 *
 * HOW:
 * 1. Creates a fetch double returning HTTP 422 with the stable PDF_INVALID_SELECTION payload.
 * 2. Starts the NDJSON generator and requests its first event.
 * 3. Captures the rejected promise without depending on browser rendering.
 * 4. Verifies the typed client error and the backend-provided public message.
 */
test("preserves a safe structured error from a rejected stream request", async () => {
  const fetchImplementation = (async () => new Response(JSON.stringify({
    code: "PDF_INVALID_SELECTION",
    message: "The selection must contain between 15 and 100 words.",
    details: { wordCount: 14 }
  }), {
    status: 422,
    headers: { "content-type": "application/json" }
  })) as typeof fetch;

  await assert.rejects(
    streamNdjson({
      path: "/api/tasks",
      payload: {},
      decode: JSON.parse,
      fetchImplementation
    }).next(),
    (error: unknown) => error instanceof StreamRequestError
      && error.message === "The selection must contain between 15 and 100 words."
  );
});
