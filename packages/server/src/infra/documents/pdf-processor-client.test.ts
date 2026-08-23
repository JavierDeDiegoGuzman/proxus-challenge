import assert from "node:assert/strict";
import test from "node:test";
import { Effect } from "effect";
import { makePdfProcessorClient } from "./pdf-processor-client.ts";

const canonicalDocument = {
  schemaVersion: 1 as const,
  contentHash: "a".repeat(64),
  pageCount: 1,
  offsetEncoding: "utf-16" as const,
  pageSeparator: "\n\n" as const,
  text: "Hello PDF",
  pages: [{
    pageNumber: 1,
    text: "Hello PDF",
    startOffset: 0,
    endOffset: 9
  }]
};

/** Creates a processor client with a deterministic fetch implementation for one test. */
function clientWith(fetchImplementation: typeof fetch) {
  return makePdfProcessorClient({
    baseUrl: "http://processor.test/",
    timeoutMs: 1_000,
    fetch: fetchImplementation
  });
}

test("forwards one PDF and decodes the canonical document", async () => {
  const received: { url: string; file?: File } = { url: "" };
  const client = clientWith((async (input, init) => {
    received.url = String(input);
    received.file = (init?.body as FormData).get("file") as File;
    return new Response(JSON.stringify(canonicalDocument), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  }) as typeof fetch);

  const document = await Effect.runPromise(client.extract({
    bytes: new TextEncoder().encode("pdf bytes"),
    fileName: "notes.pdf",
    contentType: "application/pdf"
  }));

  assert.deepEqual(document, canonicalDocument);
  assert.equal(received.url, "http://processor.test/v1/documents/extract");
  assert.equal(received.file?.name, "notes.pdf");
  assert.equal(received.file?.type, "application/pdf");
  assert.equal(await received.file?.text(), "pdf bytes");
});

test("preserves a structured processor rejection", async () => {
  const rejection = {
    code: "PDF_PAGE_LIMIT_EXCEEDED",
    message: "The PDF exceeds the maximum of 20 pages.",
    details: {}
  } as const;
  const client = clientWith((async () => new Response(JSON.stringify(rejection), {
    status: 422,
    headers: { "content-type": "application/json" }
  })) as typeof fetch);

  const error = await Effect.runPromise(Effect.flip(client.extract({
    bytes: new Uint8Array(),
    fileName: "long.pdf",
    contentType: "application/pdf"
  })));

  assert.deepEqual(error, rejection);
});

test("maps a malformed processor response to unavailable", async () => {
  const client = clientWith((async () => new Response("not-json", { status: 200 })) as typeof fetch);

  const error = await Effect.runPromise(Effect.flip(client.extract({
    bytes: new Uint8Array(),
    fileName: "broken.pdf",
    contentType: "application/pdf"
  })));

  assert.equal(error.code, "PDF_PROCESSOR_UNAVAILABLE");
  assert.deepEqual(error.details, {});
});
