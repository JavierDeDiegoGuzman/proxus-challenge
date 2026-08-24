import assert from "node:assert/strict";
import test from "node:test";
import type { CanonicalDocument } from "@proxus/shared";
import { Effect } from "effect";
import { CanonicalDocumentStorageError } from "../../domain/documents/canonical-document-repository.ts";
import { persistDocumentExtraction } from "./handlers.ts";

const document: CanonicalDocument = {
  schemaVersion: 2,
  contentHash: "a".repeat(64),
  pageCount: 1,
  offsetEncoding: "utf-16",
  pageSeparator: "\n\n",
  text: "Graph lesson",
  pages: [{
    pageNumber: 1,
    startOffset: 0,
    endOffset: 12,
    blocks: [{ type: "paragraph", startOffset: 0, endOffset: 12 }]
  }]
};

/**
 * WHAT: Verifies background graph generation is enqueued only after both the opaque analysis and
 * canonical document have been stored successfully.
 *
 * HOW:
 * 1. Creates analysis, document, and graph-runner doubles that append their operation to one list.
 * 2. Persists a deterministic processor extraction through the handler's storage workflow.
 * 3. Verifies the workflow returns the canonical document unchanged.
 * 4. Verifies analysis storage precedes document storage and enqueue happens last.
 */
test("persists both document artifacts before enqueueing graph generation", async () => {
  const operations: Array<string> = [];

  const result = await Effect.runPromise(persistDocumentExtraction({
    document,
    analysisDocument: '{"schema_name":"DoclingDocument"}'
  }, {
    analyses: {
      save: () => Effect.sync(() => {
        operations.push("analysis");
      }),
      get: () => Effect.die("unused")
    },
    documents: {
      save: () => Effect.sync(() => {
        operations.push("document");
      }),
      get: () => Effect.die("unused")
    },
    graphJobs: {
      enqueue: () => Effect.sync(() => {
        operations.push("enqueue");
      })
    }
  }));

  assert.deepEqual(result, document);
  assert.deepEqual(operations, ["analysis", "document", "enqueue"]);
});

/**
 * WHAT: Verifies graph generation is not enqueued when canonical document persistence fails after
 * the analysis artifact was written.
 *
 * HOW:
 * 1. Creates a successful analysis repository and a canonical repository that returns its typed
 *    storage failure.
 * 2. Creates an enqueue double that would record any invalid scheduling attempt.
 * 3. Executes and flips the storage workflow failure channel.
 * 4. Verifies the stable public storage error and confirms enqueue never ran.
 */
test("does not enqueue graph generation when document storage fails", async () => {
  let enqueued = false;
  const error = await Effect.runPromise(Effect.flip(persistDocumentExtraction({
    document,
    analysisDocument: "{}"
  }, {
    analyses: {
      save: () => Effect.void,
      get: () => Effect.die("unused")
    },
    documents: {
      save: () => Effect.fail(new CanonicalDocumentStorageError({ reason: "expected" })),
      get: () => Effect.die("unused")
    },
    graphJobs: {
      enqueue: () => Effect.sync(() => {
        enqueued = true;
      })
    }
  })));

  assert.equal(error.code, "PDF_DOCUMENT_STORAGE_UNAVAILABLE");
  assert.equal(enqueued, false);
});
