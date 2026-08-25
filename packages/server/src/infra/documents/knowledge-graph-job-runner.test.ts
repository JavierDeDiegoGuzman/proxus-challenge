import assert from "node:assert/strict";
import test from "node:test";
import type { KnowledgeGraph, KnowledgeGraphStatus } from "@proxus/shared";
import { Effect } from "effect";
import {
  DocumentAnalysisNotFound,
  type DocumentAnalysisRepository
} from "../../domain/documents/document-analysis-repository.ts";
import {
  KnowledgeGraphNotFound,
  type KnowledgeGraphRepository
} from "../../domain/documents/knowledge-graph-repository.ts";
import { PdfKnowledgeGraphProcessorError } from "./pdf-processor-client.ts";
import {
  makeKnowledgeGraphJobRunner,
  type KnowledgeGraphJobRunner
} from "./knowledge-graph-job-runner.ts";

type ExtractGraph = Parameters<typeof makeKnowledgeGraphJobRunner>[0]["processor"]["extractGraph"];

interface RunnerHarness {
  readonly runner: KnowledgeGraphJobRunner;
  readonly storedGraphs: Map<string, KnowledgeGraph>;
}

/** Creates the smallest valid graph for one deterministic document hash. */
function graphFor(contentHash: string): KnowledgeGraph {
  return {
    schemaVersion: 1,
    generationVersion: 1,
    contentHash,
    relations: [],
    nodes: [],
    edges: []
  };
}

/** Creates a runner with in-memory repository doubles and the supplied processor behavior. */
function createHarness(extractGraph: ExtractGraph): RunnerHarness {
  const analyses: DocumentAnalysisRepository = {
    save: () => Effect.void,
    get: (contentHash) => contentHash.startsWith("missing")
      ? Effect.fail(new DocumentAnalysisNotFound({ contentHash }))
      : Effect.succeed(`{"contentHash":"${contentHash}"}`)
  };
  const storedGraphs = new Map<string, KnowledgeGraph>();
  const graphs: KnowledgeGraphRepository = {
    save: (graph) => Effect.sync(() => {
      storedGraphs.set(graph.contentHash, graph);
    }),
    get: (contentHash) => {
      const graph = storedGraphs.get(contentHash);
      return graph === undefined
        ? Effect.fail(new KnowledgeGraphNotFound({ contentHash }))
        : Effect.succeed(graph);
    }
  };

  return {
    runner: makeKnowledgeGraphJobRunner({
      analyses,
      graphs,
      processor: { extractGraph }
    }),
    storedGraphs
  };
}

/** Waits for one public runner status without relying on arbitrary timer delays. */
async function waitForStatus(
  runner: KnowledgeGraphJobRunner,
  contentHash: string,
  expected: KnowledgeGraphStatus["status"]
): Promise<KnowledgeGraphStatus> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const status = await Effect.runPromise(runner.getStatus(contentHash));
    if (status.status === expected) {
      return status;
    }
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  throw new Error(`Timed out waiting for graph status ${expected}`);
}

/**
 * WHAT: Verifies duplicate enqueues share one background generation and expose running then ready
 * status without blocking the enqueue call on processor completion.
 *
 * HOW:
 * 1. Creates a processor double held behind an explicit promise gate and counts invocations.
 * 2. Enqueues the same content hash twice through the process-local runner.
 * 3. Verifies public status reaches running while the processor promise is still unresolved.
 * 4. Releases the processor, waits for ready, and verifies one graph was stored after one call.
 */
test("deduplicates in-flight graph generation and publishes status", async () => {
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const { runner, storedGraphs } = createHarness((request) => {
    calls += 1;
    return Effect.promise(() => gate).pipe(Effect.map(() => graphFor(request.contentHash)));
  });
  const contentHash = "a".repeat(64);

  await Effect.runPromise(Effect.all([
    runner.enqueue(contentHash),
    runner.enqueue(contentHash)
  ], { concurrency: "unbounded" }));
  await waitForStatus(runner, contentHash, "running");
  release?.();
  const ready = await waitForStatus(runner, contentHash, "ready");

  assert.equal(calls, 1);
  assert.equal(storedGraphs.size, 1);
  assert.equal(ready.status, "ready");
});

/**
 * WHAT: Verifies the runner processes different documents in FIFO order with maximum concurrency
 * one even when both jobs are enqueued together.
 *
 * HOW:
 * 1. Creates a processor double that records start order and active-call count.
 * 2. Enqueues hashes A and B without waiting for either graph generation.
 * 3. Lets each processor call yield once before returning its graph.
 * 4. Waits for both graphs and verifies A started before B and active calls never exceeded one.
 */
test("runs graph jobs in FIFO order with concurrency one", async () => {
  const order: Array<string> = [];
  let active = 0;
  let maximumActive = 0;
  const { runner } = createHarness((request) => Effect.promise(async () => {
    order.push(request.contentHash);
    active += 1;
    maximumActive = Math.max(maximumActive, active);
    await new Promise<void>((resolve) => setImmediate(resolve));
    active -= 1;
    return graphFor(request.contentHash);
  }));
  const first = "b".repeat(64);
  const second = "c".repeat(64);

  await Effect.runPromise(Effect.all([
    runner.enqueue(first),
    runner.enqueue(second)
  ], { concurrency: "unbounded" }));
  await Promise.all([
    waitForStatus(runner, first, "ready"),
    waitForStatus(runner, second, "ready")
  ]);

  assert.deepEqual(order, [first, second]);
  assert.equal(maximumActive, 1);
});

/**
 * WHAT: Verifies a status read resumes generation when persisted analysis survives but process-local
 * job state and the generated graph are absent after a backend restart.
 *
 * HOW:
 * 1. Creates a fresh runner whose analysis repository contains the requested document.
 * 2. Reads status before any graph or in-memory job state exists.
 * 3. Verifies the read reports pending and the background processor reaches ready.
 * 4. Verifies recovery invokes graph extraction exactly once.
 */
test("re-enqueues a missing graph after process-local state is lost", async () => {
  let calls = 0;
  const { runner } = createHarness((request) => {
    calls += 1;
    return Effect.succeed(graphFor(request.contentHash));
  });
  const contentHash = "e".repeat(64);

  const pending = await Effect.runPromise(runner.getStatus(contentHash));
  const ready = await waitForStatus(runner, contentHash, "ready");

  assert.equal(pending.status, "pending");
  assert.equal(ready.status, "ready");
  assert.equal(calls, 1);
});

/**
 * WHAT: Verifies graph failures remain stable and are not retried automatically, while the
 * explicit retry operation can enqueue the same document again and reach ready.
 *
 * HOW:
 * 1. Configures the processor double to fail its first call and succeed its second.
 * 2. Enqueues once and waits for the safe failed status.
 * 3. Calls ordinary enqueue again and verifies it does not start an automatic retry.
 * 4. Calls the explicit retry operation, waits for ready, and verifies exactly two total calls.
 */
test("requires explicit retry after a failed graph job", async () => {
  let calls = 0;
  const { runner } = createHarness((request) => {
    calls += 1;
    return calls === 1
      ? Effect.fail(new PdfKnowledgeGraphProcessorError({ reason: "expected test failure" }))
      : Effect.succeed(graphFor(request.contentHash));
  });
  const contentHash = "d".repeat(64);

  await Effect.runPromise(runner.enqueue(contentHash));
  const failed = await waitForStatus(runner, contentHash, "failed");
  await Effect.runPromise(runner.enqueue(contentHash));
  assert.equal(calls, 1);
  assert.deepEqual(failed, {
    status: "failed",
    message: "The knowledge graph could not be generated."
  });

  const retried = await Effect.runPromise(runner.retry(contentHash));
  assert.equal(retried.status, "pending");
  await waitForStatus(runner, contentHash, "ready");
  assert.equal(calls, 2);
});
