import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect } from "effect";
import { makeFileCanonicalDocumentRepository } from "./file-canonical-document-repository.ts";

const canonicalDocument = {
  schemaVersion: 2 as const,
  contentHash: "a".repeat(64),
  pageCount: 2,
  offsetEncoding: "utf-16" as const,
  pageSeparator: "\n\n" as const,
  text: "First page text.\n\nSecond page text.",
  pages: [
    {
      pageNumber: 1,
      startOffset: 0,
      endOffset: 16,
      blocks: [{ type: "paragraph" as const, startOffset: 0, endOffset: 16 }]
    },
    {
      pageNumber: 2,
      startOffset: 18,
      endOffset: 35,
      blocks: [{ type: "paragraph" as const, startOffset: 18, endOffset: 35 }]
    }
  ]
};

/** Creates a file repository with the real Node platform services for one isolated test directory. */
function makeRepository(directory: string) {
  return Effect.runPromise(
    makeFileCanonicalDocumentRepository(directory).pipe(Effect.provide(NodeServices.layer))
  );
}

/**
 * WHAT: Verifies that the file-backed adapter saves and reloads a complete canonical PDF document
 * through the provider-neutral repository contract without changing its text or offsets.
 *
 * HOW:
 * 1. Creates an isolated temporary database directory with the real Node filesystem services.
 * 2. Saves a deterministic two-page canonical document using its content hash.
 * 3. Loads the same reference through the repository get operation.
 * 4. Verifies that every canonical field, page range, separator, and text value is unchanged.
 */
test("saves and loads a canonical document", async () => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-documents-"));
  try {
    const repository = await makeRepository(directory);
    await Effect.runPromise(repository.save(canonicalDocument));
    const loaded = await Effect.runPromise(repository.get(canonicalDocument.contentHash));

    assert.deepEqual(loaded, canonicalDocument);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * WHAT: Verifies that a missing content hash remains a typed repository error instead of becoming
 * an empty document, generic exception, or storage-specific filesystem failure.
 *
 * HOW:
 * 1. Creates an empty isolated document database directory.
 * 2. Requests a deterministic content hash that has never been saved.
 * 3. Flips the Effect failure channel so the repository error can be inspected.
 * 4. Verifies the CanonicalDocumentNotFound tag and the original requested reference.
 */
test("returns a typed not-found error", async () => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-documents-"));
  try {
    const repository = await makeRepository(directory);
    const error = await Effect.runPromise(Effect.flip(repository.get("missing-document")));

    assert.equal(error._tag, "CanonicalDocumentNotFound");
    assert.equal(error.contentHash, "missing-document");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * WHAT: Verifies that persisted JSON is decoded against CanonicalDocument and that malformed data
 * is reported through the explicit serialization error channel.
 *
 * HOW:
 * 1. Creates an isolated document database and writes an invalid canonical JSON object directly.
 * 2. Uses the encoded content hash filename expected by the infrastructure adapter.
 * 3. Loads the corrupted record through the repository contract and inspects its failure.
 * 4. Verifies the CanonicalDocumentSerializationError tag rather than accepting invalid data.
 */
test("rejects persisted data that violates the canonical schema", async () => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-documents-"));
  try {
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, `${encodeURIComponent(canonicalDocument.contentHash)}.json`), "{}\n");
    const repository = await makeRepository(directory);
    const error = await Effect.runPromise(Effect.flip(repository.get(canonicalDocument.contentHash)));

    assert.equal(error._tag, "CanonicalDocumentSerializationError");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * WHAT: Verifies that an unusable database path produces a typed storage failure when saving a
 * canonical document instead of leaking a raw Node filesystem exception.
 *
 * HOW:
 * 1. Creates a temporary regular file that blocks creation of a nested documents directory.
 * 2. Configures the repository beneath that file and attempts to save a valid document.
 * 3. Flips the Effect failure channel to inspect the infrastructure mapping.
 * 4. Verifies that the result is CanonicalDocumentStorageError.
 */
test("maps filesystem write failures to a typed storage error", async () => {
  const root = await mkdtemp(join(tmpdir(), "proxus-documents-"));
  try {
    const blocker = join(root, "blocker");
    await writeFile(blocker, "not a directory");
    const repository = await makeRepository(join(blocker, "documents"));
    const error = await Effect.runPromise(Effect.flip(repository.save(canonicalDocument)));

    assert.equal(error._tag, "CanonicalDocumentStorageError");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
