import assert from "node:assert/strict";
import test from "node:test";
import { Effect } from "effect";
import { makePdfProcessorClient } from "./pdf-processor-client.ts";

const canonicalDocument = {
  schemaVersion: 2 as const,
  contentHash: "a".repeat(64),
  pageCount: 1,
  offsetEncoding: "utf-16" as const,
  pageSeparator: "\n\n" as const,
  text: "Hello PDF",
  pages: [{
    pageNumber: 1,
    startOffset: 0,
    endOffset: 9,
    blocks: [{ type: "paragraph" as const, startOffset: 0, endOffset: 9 }]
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

/**
 * WHAT: Verifies the complete successful proxy contract: the backend sends the original upload as
 * one multipart file to the processor endpoint and returns the decoded canonical document.
 *
 * HOW:
 * 1. Creates a fetch double that captures the destination URL and multipart file.
 * 2. Makes the double return a contract-valid canonical document with HTTP 200 JSON metadata.
 * 3. Calls extract with known bytes, the filename "notes.pdf", and application/pdf media type.
 * 4. Verifies that the returned value exactly matches the canonical processor response.
 * 5. Verifies the /v1/documents/extract URL and that bytes, filename, and media type were forwarded
 *    unchanged in the single file part.
 */
test("forwards one PDF and decodes the canonical document", async () => {
  const received: { url: string; file?: File } = { url: "" };
  const client = clientWith((async (input, init) => {
    // Capture the multipart boundary values before returning the deterministic upstream response.
    received.url = String(input);
    received.file = (init?.body as FormData).get("file") as File;
    return new Response(JSON.stringify({
      document: canonicalDocument,
      analysisDocument: '{"schema_name":"DoclingDocument"}'
    }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  }) as typeof fetch);

  const extraction = await Effect.runPromise(client.extract({
    bytes: new TextEncoder().encode("pdf bytes"),
    fileName: "notes.pdf",
    contentType: "application/pdf"
  }));

  assert.deepEqual(extraction, {
    document: canonicalDocument,
    analysisDocument: '{"schema_name":"DoclingDocument"}'
  });
  assert.equal(received.url, "http://processor.test/v1/documents/extract");
  assert.equal(received.file?.name, "notes.pdf");
  assert.equal(received.file?.type, "application/pdf");
  assert.equal(await received.file?.text(), "pdf bytes");
});

/**
 * WHAT: Verifies that a contract-valid processor rejection keeps its HTTP meaning, stable error
 * code, message, and details when it crosses the TypeScript backend adapter.
 *
 * HOW:
 * 1. Defines the canonical PDF_PAGE_LIMIT_EXCEEDED error payload expected for status 422.
 * 2. Configures a fetch double to return that payload as JSON with HTTP 422.
 * 3. Calls extract and flips the Effect so the typed rejection can be inspected directly.
 * 4. Verifies that the adapter returns the complete upstream error object without rewriting it.
 */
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

  // Effect.flip keeps the assertion on the typed failure channel instead of catching a defect.
  const error = await Effect.runPromise(Effect.flip(client.extract({
    bytes: new Uint8Array(),
    fileName: "long.pdf",
    contentType: "application/pdf"
  })));

  assert.deepEqual(error, rejection);
});

/**
 * WHAT: Verifies that an HTTP 200 response containing invalid JSON is not treated as a successful
 * extraction and is converted to the generic PDF_PROCESSOR_UNAVAILABLE boundary error.
 *
 * HOW:
 * 1. Configures a fetch double to return the non-JSON body "not-json" with HTTP 200.
 * 2. Calls extract with a deterministic upload and flips the Effect failure channel.
 * 3. Verifies that the malformed success response becomes PDF_PROCESSOR_UNAVAILABLE.
 * 4. Verifies that public details stay empty so the upstream body is not leaked.
 */
test("maps a malformed processor response to unavailable", async () => {
  const client = clientWith((async () => new Response("not-json", { status: 200 })) as typeof fetch);

  // Invalid upstream data must fail at the adapter boundary even though the HTTP status is 200.
  const error = await Effect.runPromise(Effect.flip(client.extract({
    bytes: new Uint8Array(),
    fileName: "broken.pdf",
    contentType: "application/pdf"
  })));

  assert.equal(error.code, "PDF_PROCESSOR_UNAVAILABLE");
  assert.deepEqual(error.details, {});
});
