import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FeedbackRecord } from "@proxus/shared";
import type { AgentTrace } from "../src/domain/observability/trace.ts";
import { evalCandidateFrom, triageFeedback } from "../src/domain/feedback/triage.ts";

/**
 * Turns stored ratings into eval candidates.
 *
 * Joins `.data/feedback/feedback.jsonl` with `.data/traces/traces.jsonl`, prints
 * where the negative ratings point, and writes one candidate per negative rating
 * to `.data/evals/candidates/feedback-candidates.jsonl`. A candidate is reviewed
 * by a person before it becomes a case in `conversations.ts`: a student's
 * thumbs-down is a signal, not ground truth.
 *
 * Usage: pnpm --filter @proxus/server feedback:triage
 */

const DATA = process.env["DATA_DIR"] ?? ".data";

const readJsonl = <T>(path: string): T[] =>
  existsSync(path)
    ? readFileSync(path, "utf8")
        .split("\n")
        .filter((line) => line.trim().length > 0)
        .flatMap((line) => {
          try {
            return [JSON.parse(line) as T];
          } catch {
            return [];
          }
        })
    : [];

const feedback = readJsonl<FeedbackRecord>(join(DATA, "feedback", "feedback.jsonl"));
const traces = new Map(readJsonl<AgentTrace>(join(DATA, "traces", "traces.jsonl")).map((trace) => [trace.traceId, trace]));

const counts = new Map<string, number>();
for (const record of feedback) {
  const trace = record.traceId === undefined ? undefined : traces.get(record.traceId);
  const bucket = triageFeedback(record, trace);
  counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
}

const candidates = feedback.flatMap((record) => {
  const candidate = evalCandidateFrom(record, record.traceId === undefined ? undefined : traces.get(record.traceId));
  return candidate === undefined ? [] : [candidate];
});

const outDir = join(DATA, "evals", "candidates");
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, "feedback-candidates.jsonl");
writeFileSync(outFile, candidates.map((candidate) => JSON.stringify(candidate)).join("\n") + (candidates.length > 0 ? "\n" : ""), "utf8");

console.log(`feedback: ${feedback.length} valoraciones, ${traces.size} trazas`);
for (const [bucket, count] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${bucket.padEnd(18)} ${count}`);
}

const blindSpots = candidates.filter((candidate) => candidate.bucket === "trace-blind-spot");
if (blindSpots.length > 0) {
  console.log("\npuntos ciegos de la traza (roto para el estudiante, clean para la traza):");
  for (const candidate of blindSpots) {
    console.log(`  - "${candidate.input.slice(0, 70)}" → ${candidate.rejectedOutput.slice(0, 70).replace(/\n/g, " ")}`);
  }
}

console.log(`\n${candidates.length} candidatos a caso de eval en ${outFile}`);
