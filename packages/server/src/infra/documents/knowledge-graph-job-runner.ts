import type { KnowledgeGraphStatus } from "@proxus/shared";
import { Context, Effect, Layer } from "effect";
import {
  DocumentAnalysisRepository,
  type DocumentAnalysisRepository as DocumentAnalysisRepositoryType
} from "../../domain/documents/document-analysis-repository.ts";
import {
  KnowledgeGraphRepository,
  type KnowledgeGraphRepository as KnowledgeGraphRepositoryType
} from "../../domain/documents/knowledge-graph-repository.ts";
import {
  PdfProcessorClient,
  type PdfProcessorClient as PdfProcessorClientType
} from "./pdf-processor-client.ts";

const failedStatus = {
  status: "failed",
  message: "The knowledge graph could not be generated."
} as const satisfies KnowledgeGraphStatus;

type InMemoryStatus = Exclude<KnowledgeGraphStatus, { readonly status: "ready" }>;

interface KnowledgeGraphJobDependencies {
  readonly analyses: DocumentAnalysisRepositoryType;
  readonly graphs: KnowledgeGraphRepositoryType;
  readonly processor: Pick<PdfProcessorClientType, "extractGraph">;
}

export interface KnowledgeGraphJobRunner {
  readonly enqueue: (contentHash: string) => Effect.Effect<void>;
  readonly getStatus: (contentHash: string) => Effect.Effect<KnowledgeGraphStatus>;
  readonly retry: (contentHash: string) => Effect.Effect<KnowledgeGraphStatus>;
}

export const KnowledgeGraphJobRunner = Context.Service<KnowledgeGraphJobRunner>(
  "@proxus/server/documents/KnowledgeGraphJobRunner"
);

/** Creates one ephemeral FIFO graph runner with process-local concurrency of exactly one. */
export function makeKnowledgeGraphJobRunner(
  dependencies: KnowledgeGraphJobDependencies
): KnowledgeGraphJobRunner {
  const queue: Array<string> = [];
  const statuses = new Map<string, InMemoryStatus>();
  let workerActive = false;

  /** Generates and persists one graph, recording only a safe terminal failure in memory. */
  const runJob = (contentHash: string): Effect.Effect<void> =>
    dependencies.graphs.get(contentHash).pipe(
      Effect.matchEffect({
        onSuccess: () => Effect.sync(() => {
          statuses.delete(contentHash);
        }),
        onFailure: () => dependencies.analyses.get(contentHash).pipe(
          Effect.flatMap((analysisDocument) => dependencies.processor.extractGraph({
            contentHash,
            analysisDocument
          })),
          Effect.flatMap((graph) => dependencies.graphs.save(graph)),
          Effect.matchEffect({
            onSuccess: () => Effect.sync(() => {
              statuses.delete(contentHash);
            }),
            onFailure: (error) => Effect.sync(() => {
              statuses.set(contentHash, failedStatus);
            }).pipe(
              Effect.tap(() => Effect.logWarning(
                `Knowledge graph job failed with ${error._tag}`
              ))
            )
          })
        )
      })
    );

  /** Drains queued hashes sequentially and releases the worker when the FIFO becomes empty. */
  const drain = (): Effect.Effect<void> => Effect.suspend(() => {
    const contentHash = queue.shift();
    if (contentHash === undefined) {
      workerActive = false;
      return Effect.void;
    }

    statuses.set(contentHash, { status: "running" });
    return runJob(contentHash).pipe(Effect.flatMap(drain));
  });

  /** Adds one hash to the FIFO unless it is already pending, running, or failed without retry. */
  const schedule = (contentHash: string, retryFailed: boolean): Effect.Effect<void> =>
    Effect.gen(function* () {
      const shouldStartWorker = yield* Effect.sync(() => {
        const current = statuses.get(contentHash);
        if (current?.status === "pending" || current?.status === "running") {
          return false;
        }
        if (current?.status === "failed" && !retryFailed) {
          return false;
        }

        statuses.set(contentHash, { status: "pending" });
        queue.push(contentHash);
        if (workerActive) {
          return false;
        }
        workerActive = true;
        return true;
      });

      if (shouldStartWorker) {
        yield* Effect.forkDetach(drain(), { startImmediately: true });
      }
    });

  /** Enqueues ordinary post-upload work without automatically retrying known failures. */
  const enqueue = (contentHash: string): Effect.Effect<void> => schedule(contentHash, false);

  /** Loads a ready graph or reports safe process-local state, re-enqueuing only missing work. */
  const getStatus = (contentHash: string): Effect.Effect<KnowledgeGraphStatus> =>
    dependencies.graphs.get(contentHash).pipe(
      Effect.matchEffect({
        onSuccess: (graph) => Effect.succeed({ status: "ready" as const, graph }),
        onFailure: (error) => {
          const current = statuses.get(contentHash);
          if (current !== undefined) {
            return Effect.succeed(current);
          }
          if (error._tag !== "KnowledgeGraphNotFound") {
            return Effect.succeed(failedStatus);
          }
          return enqueue(contentHash).pipe(
            Effect.map(() => ({ status: "pending" as const }))
          );
        }
      })
    );

  /** Explicitly re-enqueues failed, absent, or corrupt work while preserving ready/in-flight state. */
  const retry = (contentHash: string): Effect.Effect<KnowledgeGraphStatus> =>
    dependencies.graphs.get(contentHash).pipe(
      Effect.matchEffect({
        onSuccess: (graph) => Effect.succeed({ status: "ready" as const, graph }),
        onFailure: () => {
          const current = statuses.get(contentHash);
          if (current?.status === "pending" || current?.status === "running") {
            return Effect.succeed(current);
          }
          return schedule(contentHash, true).pipe(
            Effect.map(() => ({ status: "pending" as const }))
          );
        }
      })
    );

  return { enqueue, getStatus, retry };
}

/** Composes the process-local graph runner from its existing storage and processor services. */
const layer = Layer.effect(
  KnowledgeGraphJobRunner,
  Effect.gen(function* () {
    const analyses = yield* DocumentAnalysisRepository;
    const graphs = yield* KnowledgeGraphRepository;
    const processor = yield* PdfProcessorClient;
    return makeKnowledgeGraphJobRunner({ analyses, graphs, processor });
  })
);

export const KnowledgeGraphJobRunnerLive = { layer };
