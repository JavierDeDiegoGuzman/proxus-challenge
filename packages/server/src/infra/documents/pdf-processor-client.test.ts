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
    graphTimeoutMs: 2_000,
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

/**
 * WHAT: Verifies deferred graph extraction sends stored Docling analysis as JSON to the private
 * graph endpoint and validates the neutral graph response before returning it to the runner.
 *
 * HOW:
 * 1. Creates a fetch double that captures the URL, method, headers, and JSON body.
 * 2. Returns a schema-valid empty knowledge graph for the requested PDF content hash.
 * 3. Calls extractGraph with an opaque serialized DoclingDocument.
 * 4. Verifies the private endpoint, request envelope, and decoded graph result.
 */
test("sends stored analysis and decodes a knowledge graph", async () => {
  const received: { url?: string; init?: RequestInit | undefined } = {};
  const contentHash = "c".repeat(64);
  const client = clientWith((async (input, init) => {
    received.url = String(input);
    received.init = init;
    return new Response(JSON.stringify({
      schemaVersion: 1,
      generationVersion: 1,
      contentHash,
      relations: [],
      nodes: [],
      edges: []
    }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  }) as typeof fetch);

  const graph = await Effect.runPromise(client.extractGraph({
    contentHash,
    analysisDocument: '{"schema_name":"DoclingDocument"}'
  }));

  assert.equal(received.url, "http://processor.test/v1/graphs/extract");
  assert.equal(received.init?.method, "POST");
  assert.equal((received.init?.headers as Record<string, string>)["content-type"], "application/json");
  assert.deepEqual(JSON.parse(String(received.init?.body)), {
    contentHash,
    analysisDocument: '{"schema_name":"DoclingDocument"}'
  });
  assert.equal(graph.contentHash, contentHash);
});

/**
 * WHAT: Verifies a graph response for a different source document is rejected even when its JSON
 * shape is otherwise valid, preventing cross-document graph persistence.
 *
 * HOW:
 * 1. Configures the private processor double to return a valid empty graph for hash D.
 * 2. Requests graph extraction for hash E using stored analysis.
 * 3. Flips the Effect failure channel to inspect the adapter error.
 * 4. Verifies the mismatch becomes PdfKnowledgeGraphProcessorError.
 */
test("rejects a graph for a different content hash", async () => {
  const client = clientWith((async () => new Response(JSON.stringify({
    schemaVersion: 1,
    generationVersion: 1,
    contentHash: "d".repeat(64),
    relations: [],
    nodes: [],
    edges: []
  }), {
    status: 200,
    headers: { "content-type": "application/json" }
  })) as typeof fetch);

  const error = await Effect.runPromise(Effect.flip(client.extractGraph({
    contentHash: "e".repeat(64),
    analysisDocument: "{}"
  })));

  assert.equal(error._tag, "PdfKnowledgeGraphProcessorError");
});
