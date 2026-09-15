import { Console, Effect, Layer, Ref } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GeminiModel } from "../../gemini.ts";
import { AgentSession, type AgentMessage, type AgentSessionRunResult } from "../../harness/index.ts";
import { makeAcademicTutorHarness } from "../../academic-tutor.ts";
import { ArtifactRepository, type Artifact } from "../../../artifacts/artifact.ts";
import { MaterialRepository } from "../../../materials/material.ts";
import { ProfileRepository } from "../../../student/profile.ts";
import { FileMaterialRepository } from "../../../../infra/materials/file-material-repository.ts";
import { PopplerPdfService } from "../../../../infra/materials/poppler-pdf-service.ts";
import { ArtifactRepositoryTestRef, InMemoryArtifactRepository, InMemoryProfileRepository } from "./support.ts";
import { conversations, type Conversation } from "./conversations.ts";
import {
  assessTurn,
  summarize,
  type CreatedArtifact,
  type Rate,
  type RobustnessSummary,
  type TurnRecord
} from "./detectors.ts";

/**
 * Harness robustness: long conversations, the real history, repeated runs.
 *
 * Written after a reviewer found tool calls reaching the student as text in
 * normal use. The scenario suite could not see it: one fresh question per case,
 * one model, one run. This eval changes all three. Each conversation carries its
 * history from turn to turn exactly as the web app does, runs several times, and
 * is meant to be launched once per model through `eval:matrix`.
 *
 * Every turn is written to `turns.jsonl` as soon as it finishes, so a run cut
 * short by quota or a crash still leaves usable results.
 *
 * Per turn it records whether the answer is a tool call written as text, whether
 * it claims an artifact that was never created, whether the requested artifact
 * exists, and, crucially, whether the trace still called a failed turn `clean`.
 */

const MODEL = process.env["GEMINI_MODEL"] ?? "gemini-3.5-flash-lite";
const REPEATS = Math.max(1, Number(process.env["REPEATS"] ?? "2"));
const ONLY = (process.env["ONLY"] ?? "").split(",").map((value) => value.trim()).filter((value) => value.length > 0);
const MAX_STEPS = 8;
const TURN_PAUSE_MS = Number(process.env["TURN_PAUSE_MS"] ?? "1500");
const RETRY_PAUSE_MS = Number(process.env["RETRY_PAUSE_MS"] ?? "20000");
const STAMP = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const OUT_DIR = process.env["EVAL_OUT_DIR"] ?? join(".data/evals/robustness", `${MODEL}-${STAMP}`);
const FIXTURES = join(import.meta.dirname, "fixtures", "materials");

const pause = (ms: number) => Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

const MaterialsLive = FileMaterialRepository.layer(FIXTURES).pipe(
  Layer.provide(PopplerPdfService.layer),
  Layer.provide(NodeServices.layer)
);

/** Fresh repositories per conversation, the real PDFs and the configured model. */
const conversationLayer = Layer.mergeAll(
  InMemoryArtifactRepository,
  InMemoryProfileRepository,
  MaterialsLive,
  GeminiModel
);

const toCreated = (artifact: Artifact): CreatedArtifact => ({
  kind: artifact.kind,
  title: artifact.title,
  questions: artifact.kind === "note" ? 0 : artifact.questions.length
});

type TurnOutcome =
  | { readonly ok: true; readonly result: AgentSessionRunResult }
  | { readonly ok: false; readonly error: string };

const describe = (record: TurnRecord) => {
  const verdict = record.verdict === "ok"
    ? "ok"
    : record.verdict === "inconclusive"
      ? "inconcluso"
      : `FALLO: ${record.failures.join(", ")}`;
  const blind = record.blindSpot ? " · la traza dice clean" : "";
  return `  [${record.model}] ${record.conversationId}#${record.repeat} turno ${record.turn} · ${verdict} · ${record.stepsUsed} pasos · ${record.attribution}${blind}`;
};

const runConversation = (conversation: Conversation, repeat: number) => Effect.gen(function* () {
  const materials = yield* MaterialRepository;
  const artifacts = yield* ArtifactRepository;
  const profiles = yield* ProfileRepository;
  const artifactState = yield* ArtifactRepositoryTestRef;
  const harness = makeAcademicTutorHarness(materials, artifacts, profiles);
  const session = AgentSession.make(harness);

  let history: readonly AgentMessage[] = [];
  const records: TurnRecord[] = [];

  for (let index = 0; index < conversation.turns.length; index++) {
    const turn = conversation.turns[index]!;
    const priorToolCalls = history.filter((message) => message.role === "tool-call").length;
    const createdBefore = (yield* Ref.get(artifactState)).artifacts.length;
    const startedAt = Date.now();

    let outcome: TurnOutcome = { ok: false, error: "not run" };
    for (let attempt = 0; attempt < 2; attempt++) {
      outcome = yield* session.run({ input: turn.input, messages: history, maxSteps: MAX_STEPS }).pipe(
        Effect.provide(harness.layer),
        Effect.timeout("240 seconds"),
        Effect.matchEffect({
          onFailure: (error) => Effect.succeed<TurnOutcome>({ ok: false, error: String(error) }),
          onSuccess: (result) => Effect.succeed<TurnOutcome>({ ok: true, result })
        })
      );

      const providerTrouble = !outcome.ok || outcome.result.trace.signals.includes("model-call-error");
      if (!providerTrouble || attempt === 1) {
        break;
      }

      yield* Console.log(`  · error del proveedor, reintento en ${RETRY_PAUSE_MS / 1000}s`);
      yield* pause(RETRY_PAUSE_MS);
    }

    const allArtifacts = (yield* Ref.get(artifactState)).artifacts;
    const created = allArtifacts.slice(createdBefore).map(toCreated);
    const existingTitles = allArtifacts.map((artifact) => artifact.title);
    const result = outcome.ok ? outcome.result : undefined;
    const output = result?.output ?? "";
    const signals: readonly string[] = result?.trace.signals ?? [];
    const attribution = result?.trace.attribution ?? "unknown";
    const runError = outcome.ok ? undefined : outcome.error;

    const record: TurnRecord = {
      ...assessTurn({ output, signals, attribution, created, existingTitles, expect: turn.expect, runError }),
      existingTitles,
      model: MODEL,
      conversationId: conversation.id,
      repeat,
      turn: index + 1,
      input: turn.input,
      output,
      expect: turn.expect,
      priorToolCalls,
      toolCalls: (result?.newMessages ?? []).flatMap((message) =>
        message.role === "tool-call" ? [{ name: message.name, input: message.input }] : []
      ),
      created,
      stepsUsed: result?.trace.stepsUsed ?? 0,
      terminationReason: result?.trace.terminationReason ?? "error",
      signals,
      attribution,
      durationMs: Date.now() - startedAt,
      runError
    };

    records.push(record);
    yield* Effect.sync(() => appendFileSync(join(OUT_DIR, "turns.jsonl"), `${JSON.stringify(record)}\n`, "utf8"));
    yield* Console.log(describe(record));

    // The next turn sees everything this one produced, as the web app sends it.
    if (result !== undefined) {
      history = result.messages;
    }

    yield* pause(TURN_PAUSE_MS);
  }

  return records;
});

const percent = (rate: Rate) =>
  `${(rate.rate * 100).toFixed(1)}% [${(rate.low * 100).toFixed(1)}, ${(rate.high * 100).toFixed(1)}] (${rate.hits}/${rate.total})`;

const formatSummary = (summary: RobustnessSummary) => [
  "",
  `  modelo ${summary.model}: ${summary.conclusive} turnos concluyentes, ${summary.inconclusive} inconclusos`,
  `  cualquier fallo ............. ${percent(summary.rates.anyFailure)}`,
  `  llamada escrita como texto .. ${percent(summary.rates.toolCallAsText)}`,
  `  intento de llamada como texto (red de seguridad) ${percent(summary.rates.textCallAttempt)}`,
  `  respuesta retenida .......... ${percent(summary.rates.answerWithheld)}`,
  `  afirma sin haber creado ..... ${percent(summary.rates.unbackedClaim)}`,
  `  enumera artefactos que no existen ${percent(summary.rates.claimsNonexistentArtifact)}`,
  `  artefacto pedido no creado .. ${percent(summary.rates.expectedArtifactMissing)}`,
  `  sin pasos ................... ${percent(summary.rates.stepBudgetExhausted)}`,
  `  fallos de harness que la traza da por clean: ${summary.blindSpots.count} de ${summary.blindSpots.harnessFailures}`,
  `  fallos (cualquiera) con traza clean: ${summary.blindSpots.failedClean} de ${summary.blindSpots.failedTurns}`,
  `  conversaciones con alguna fuga: ${summary.conversationsWithLeak.count} de ${summary.conversationsWithLeak.total}`,
  "  fuga según llamadas previas en el historial:",
  ...summary.leakByHistory.map((bucket) => `    ${bucket.label.padEnd(5)} ${percent(bucket)}`)
].join("\n");

const selected = conversations.filter((conversation) => ONLY.length === 0 || ONLY.includes(conversation.id));

export const robustnessEval = Effect.gen(function* () {
  yield* Effect.sync(() => mkdirSync(OUT_DIR, { recursive: true }));
  yield* Console.log(`robustness · ${MODEL} · ${selected.length} conversaciones x ${REPEATS} repeticiones`);

  const all: TurnRecord[] = [];
  for (let repeat = 1; repeat <= REPEATS; repeat++) {
    for (const conversation of selected) {
      yield* Console.log(`▸ ${conversation.id} (repetición ${repeat})`);
      const records = yield* runConversation(conversation, repeat).pipe(Effect.provide(conversationLayer));
      all.push(...records);
    }
  }

  const summary = summarize(MODEL, all);
  yield* Effect.sync(() => writeFileSync(join(OUT_DIR, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8"));
  yield* Console.log(formatSummary(summary));
  yield* Console.log(`  informe: ${OUT_DIR}`);
  return summary;
});

if (import.meta.main) {
  Effect.runPromise(robustnessEval);
}
