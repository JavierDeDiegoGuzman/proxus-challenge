import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect } from "effect";
import { makeFileDocumentAnalysisRepository } from "./file-document-analysis-repository.ts";

/** Creates a document-analysis repository backed by one isolated directory. */
function makeRepository(directory: string) {
  return Effect.runPromise(
    makeFileDocumentAnalysisRepository(directory).pipe(Effect.provide(NodeServices.layer))
  );
}

/**
 * WHAT: Verifies that opaque Docling JSON is validated, stored by content hash, and loaded without
 * changing its structured content.
 *
 * HOW:
 * 1. Creates an isolated local database directory and a small valid JSON analysis document.
 * 2. Saves that source using a deterministic PDF content hash.
 * 3. Loads the source through the repository contract.
 * 4. Parses the returned JSON and verifies its original schema marker and content.
 */
test("saves and loads a JSON document analysis", async () => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-analysis-"));
  try {
    const repository = await makeRepository(directory);
    const contentHash = "a".repeat(64);
    const source = '{"schema_name":"DoclingDocument","texts":[]}';

    await Effect.runPromise(repository.save(contentHash, source));
    const loaded = await Effect.runPromise(repository.get(contentHash));

    assert.deepEqual(JSON.parse(loaded), JSON.parse(source));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * WHAT: Verifies that malformed analysis data is rejected both before persistence and when a
 * stored file no longer contains valid JSON.
 *
 * HOW:
 * 1. Creates an isolated analysis directory and attempts to save malformed JSON.
 * 2. Verifies the save fails with DocumentAnalysisSerializationError.
 * 3. Writes malformed content directly to the repository's expected content-hash path.
 * 4. Verifies loading the corrupted file returns the same typed serialization failure.
 */
test("rejects malformed analysis JSON on save and load", async () => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-analysis-"));
  try {
    const repository = await makeRepository(directory);
    const contentHash = "b".repeat(64);
    const saveError = await Effect.runPromise(Effect.flip(repository.save(contentHash, "{")));
    assert.equal(saveError._tag, "DocumentAnalysisSerializationError");

    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, `${encodeURIComponent(contentHash)}.json`), "{");
    const loadError = await Effect.runPromise(Effect.flip(repository.get(contentHash)));
    assert.equal(loadError._tag, "DocumentAnalysisSerializationError");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * WHAT: Verifies that an unknown content hash produces the repository's typed not-found error.
 *
 * HOW:
 * 1. Creates an empty isolated analysis directory.
 * 2. Requests a source that has never been stored.
 * 3. Flips the Effect failure channel to inspect the typed error.
 * 4. Verifies the missing content hash is retained for graph error mapping.
 */
test("returns a typed error for a missing analysis", async () => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-analysis-"));
  try {
    const repository = await makeRepository(directory);
    const error = await Effect.runPromise(Effect.flip(repository.get("missing")));

    assert.equal(error._tag, "DocumentAnalysisNotFound");
    assert.equal(error.contentHash, "missing");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
