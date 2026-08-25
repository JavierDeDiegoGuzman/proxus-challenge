import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import * as NodeServices from "@effect/platform-node/NodeServices";
import type { KnowledgeGraph } from "@proxus/shared";
import { Effect } from "effect";
import { makeFileKnowledgeGraphRepository } from "./file-knowledge-graph-repository.ts";

const graph: KnowledgeGraph = {
  schemaVersion: 1,
  generationVersion: 1,
  contentHash: "a".repeat(64),
  relations: [{
    predicate: "CREATED",
    label: "created",
    sourceType: "person",
    targetType: "concept",
    description: "The person created the concept."
  }],
  nodes: [{
    id: "node_person",
    type: "person",
    name: "Ada",
    aliases: [],
    description: "A named person.",
    properties: { role: "author" },
    provenance: { pageNumbers: [1], match: "verbatim" }
  }, {
    id: "node_concept",
    type: "concept",
    name: "GraphDB",
    aliases: [],
    description: null,
    properties: {},
    provenance: { pageNumbers: [1], match: "approximate" }
  }],
  edges: [{
    id: "edge_created",
    source: "node_person",
    target: "node_concept",
    predicate: "CREATED",
    label: "created"
  }]
};

/** Creates a knowledge-graph repository backed by one isolated directory. */
function makeRepository(directory: string) {
  return Effect.runPromise(
    makeFileKnowledgeGraphRepository(directory).pipe(Effect.provide(NodeServices.layer))
  );
}

/**
 * WHAT: Verifies that a complete neutral graph is encoded, persisted by content hash, and decoded
 * without losing relation definitions, node properties, edges, or provenance.
 *
 * HOW:
 * 1. Creates an isolated local graph directory and a schema-valid graph fixture.
 * 2. Saves the graph through the provider-neutral repository contract.
 * 3. Loads it using the originating PDF content hash.
 * 4. Verifies the full decoded graph equals the original fixture.
 */
test("saves and loads a validated knowledge graph", async () => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-graph-"));
  try {
    const repository = await makeRepository(directory);

    await Effect.runPromise(repository.save(graph));
    const loaded = await Effect.runPromise(repository.get(graph.contentHash));

    assert.deepEqual(loaded, graph);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * WHAT: Verifies that malformed persisted graph JSON and structurally invalid graph JSON are both
 * rejected instead of crossing the repository as trusted chat or UI context.
 *
 * HOW:
 * 1. Creates the repository directory and writes malformed JSON at the expected hash path.
 * 2. Verifies loading fails with KnowledgeGraphSerializationError.
 * 3. Replaces it with valid JSON that omits the required graph fields.
 * 4. Verifies schema validation returns the same typed serialization boundary error.
 */
test("rejects malformed and structurally invalid stored graphs", async () => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-graph-"));
  const contentHash = "b".repeat(64);
  const filePath = join(directory, `${encodeURIComponent(contentHash)}.json`);
  try {
    const repository = await makeRepository(directory);
    await mkdir(directory, { recursive: true });
    await writeFile(filePath, "{");

    const malformed = await Effect.runPromise(Effect.flip(repository.get(contentHash)));
    assert.equal(malformed._tag, "KnowledgeGraphSerializationError");

    await writeFile(filePath, JSON.stringify({ schemaVersion: 1 }));
    const invalid = await Effect.runPromise(Effect.flip(repository.get(contentHash)));
    assert.equal(invalid._tag, "KnowledgeGraphSerializationError");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * WHAT: Verifies that an absent graph remains distinguishable from corruption and storage failure
 * so the process-local runner can enqueue generation after a restart.
 *
 * HOW:
 * 1. Creates an empty isolated graph directory.
 * 2. Requests a graph for a hash that has never completed generation.
 * 3. Flips the Effect failure channel to inspect the repository error.
 * 4. Verifies KnowledgeGraphNotFound retains the requested hash.
 */
test("returns a typed error for a missing graph", async () => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-graph-"));
  try {
    const repository = await makeRepository(directory);
    const error = await Effect.runPromise(Effect.flip(repository.get("missing")));

    assert.equal(error._tag, "KnowledgeGraphNotFound");
    assert.equal(error.contentHash, "missing");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
