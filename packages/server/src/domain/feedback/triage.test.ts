import assert from "node:assert/strict";
import type { FeedbackRecord } from "@proxus/shared";
import type { AgentTrace } from "../observability/trace.ts";
import { evalCandidateFrom, triageFeedback } from "./triage.ts";

const trace = (overrides: Partial<AgentTrace> = {}): AgentTrace => ({
  traceId: "t1",
  agent: "MagIA",
  input: "crea 20 preguntas test de física",
  output: "Tool call cli: {\"input\":\"artifacts create ...\"}",
  startedAt: "2026-09-15T10:00:00.000Z",
  endedAt: "2026-09-15T10:00:05.000Z",
  durationMs: 5000,
  steps: [],
  stepsUsed: 2,
  maxSteps: 8,
  terminationReason: "completed",
  signals: [],
  attribution: "clean",
  materialsRead: [],
  ...overrides
});

const record = (overrides: Partial<FeedbackRecord> = {}): FeedbackRecord => ({
  id: "f1",
  traceId: "t1",
  rating: "down",
  createdAt: "2026-09-15T10:01:00.000Z",
  ...overrides
});

let passed = 0;
const check = (name: string, run: () => void) => {
  run();
  passed++;
  console.log(`  ✓ ${name}`);
};

console.log("feedback.triage");

check("un voto positivo no abre ningún caso", () => {
  assert.equal(triageFeedback({ rating: "up" }, trace()), "positive");
  assert.equal(evalCandidateFrom(record({ rating: "up" }), trace()), undefined);
});

check("sin traza no se concluye nada", () => {
  assert.equal(triageFeedback({ rating: "down", reason: "broken" }, undefined), "no-trace");
});

check("si la traza ya marcó el andamiaje, el voto apunta al harness", () => {
  assert.equal(
    triageFeedback({ rating: "down", reason: "wrong" }, trace({ attribution: "scaffolding-suspected", signals: ["tool-call-as-text"] })),
    "harness"
  );
});

check("roto para el estudiante y clean para la traza es un punto ciego de la observabilidad", () => {
  assert.equal(triageFeedback({ rating: "down", reason: "broken" }, trace()), "trace-blind-spot");
});

check("incorrecta con una ejecución limpia apunta al modelo", () => {
  assert.equal(triageFeedback({ rating: "down", reason: "wrong" }, trace()), "model");
});

check("un voto negativo con traza se convierte en candidato con la pregunta real", () => {
  const candidate = evalCandidateFrom(record({ reason: "broken", comment: "salió código raro" }), trace());
  assert.equal(candidate?.input, "crea 20 preguntas test de física");
  assert.equal(candidate?.bucket, "trace-blind-spot");
  assert.equal(candidate?.comment, "salió código raro");
});

console.log(`\n  ${passed} assertions passed`);
