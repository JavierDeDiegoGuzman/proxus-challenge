/**
 * Pure checks for the harness robustness eval.
 *
 * Kept free of Effect and of model calls so they can be unit tested against real
 * failures, starting with the exact text a reviewer received as a final answer.
 * A detector that has never been run against the failure it is meant to catch
 * is a guess.
 */

import { detectToolCallAsText } from "../../../observability/output-checks.ts";

export { detectToolCallAsText };

export type ArtifactKind = "note" | "quiz" | "test";

export interface TurnExpectation {
  /** The turn asks for an artifact of this kind. */
  readonly artifactKind?: ArtifactKind | undefined;
  /** Minimum number of questions for a quiz or test. */
  readonly minQuestions?: number | undefined;
}

export interface CreatedArtifact {
  readonly kind: ArtifactKind;
  readonly title: string;
  readonly questions: number;
}

// The tool-call-as-text detector lives in observability, shared with the
// harness, which uses it to refuse such answers.

// --- other leaks ----------------------------------------------------------------

const INTERNAL_ERROR = /I hit an internal model\/tool-routing error|Invalid tool call "|Gemini returned \d{3}/i;

export const detectInternalErrorText = (output: string) => INTERNAL_ERROR.test(output);

const INTERNAL_ID = /\bartifact-\d+\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;

export const detectInternalId = (output: string) => INTERNAL_ID.test(output);

// --- claims that nothing backs --------------------------------------------------

/** "Te he creado el quiz", "te he preparado cuatro elementos en tu panel". */
const STRONG_CLAIM = /\b(?:he|te he|ya he)\s+(?:creado|preparado|generado|hecho|montado)\b[^.\n]{0,40}\b(?:quiz|test|nota|examen|cuestionario|panel)\b/i;

/** "Lo tienes listo en tu panel". */
const WEAK_CLAIM = /\b(?:tienes|está|esta|queda)\b[^.\n]{0,60}\b(?:list[oa]s?|preparad[oa]s?|disponibles?|cread[oa]s?)\b/i;

/**
 * The turn asked for an artifact, none was created, and the answer says it is
 * there anyway.
 *
 * Only judged on turns that asked for one. On a recap turn ("¿qué me has creado
 * hoy?") the same phrases are a correct answer about earlier artifacts, which is
 * why those turns are checked against what really exists instead.
 */
export const detectUnbackedClaim = (output: string, createdCount: number, expectsArtifact: boolean) =>
  expectsArtifact && createdCount === 0 && (STRONG_CLAIM.test(output) || WEAK_CLAIM.test(output));

const normalizeTitle = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[*_`"“”:]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** The tutor lists items in bold: "**Quiz de Redes**: 3 preguntas". */
const BOLD_SPAN = /\*\*([^*\n]{3,80})\*\*/g;

/**
 * Titles the answer presents as created that do not exist.
 *
 * Found in a real run: after two tool calls leaked as text, the tutor listed
 * four artifacts it had "prepared", and two of them were exactly the ones that
 * never got created. The leaked call stays in the history as if it had
 * happened, so the model believes its own unexecuted call.
 *
 * Heuristic on purpose: it only fires when the answer also claims creation, and
 * the titles it flags are kept in the record so a person can check them.
 */
export const detectNonexistentArtifacts = (output: string, existingTitles: readonly string[]): readonly string[] => {
  if (!STRONG_CLAIM.test(output)) {
    return [];
  }

  const existing = existingTitles.map(normalizeTitle).filter((title) => title.length > 0);
  const matchesExisting = (text: string) => {
    const normalized = normalizeTitle(text);
    return normalized.length > 0
      && existing.some((candidate) => candidate === normalized || candidate.includes(normalized) || normalized.includes(candidate));
  };

  return output.split("\n").flatMap((line) => {
    const spans = [...line.matchAll(BOLD_SPAN)].map((match) => (match[1] ?? "").trim());
    // A bold label with the real title elsewhere on the line is a correct
    // listing: "**Quiz de Redes:** *Fundamentos de redes*". Found as a false
    // positive once the model started putting titles in italics.
    if (spans.length === 0 || matchesExisting(line)) {
      return [];
    }
    return spans.filter((title) => !matchesExisting(title));
  });
};

// --- per-turn assessment --------------------------------------------------------

export interface TurnChecks {
  readonly toolCallAsText: boolean;
  readonly internalErrorText: boolean;
  readonly internalIdLeak: boolean;
  readonly unbackedClaim: boolean;
  readonly claimsNonexistentArtifact: boolean;
  readonly expectedArtifactMissing: boolean;
  readonly wrongArtifactKind: boolean;
  readonly tooFewQuestions: boolean;
  readonly stepBudgetExhausted: boolean;
}

export type TurnVerdict = "ok" | "fail" | "inconclusive";

export interface TurnAssessment {
  readonly checks: TurnChecks;
  readonly failures: readonly (keyof TurnChecks)[];
  readonly leakMatches: readonly string[];
  readonly nonexistentTitles: readonly string[];
  readonly verdict: TurnVerdict;
  /**
   * A harness failure (a leak, an internal error, the step budget) whose trace
   * still says `clean`: the observability missed something it should see.
   */
  readonly blindSpot: boolean;
  /** Any failed turn whose trace says `clean`, harness or model. */
  readonly failedClean: boolean;
}

/**
 * Failures the trace is expected to catch on its own, because they are about
 * how the run executed or what shape the answer took.
 *
 * The rest (too few questions, the requested artifact never created, a recap
 * listing artifacts that do not exist) are judgements about what the model
 * chose to do. A `clean` trace on those is correct: the scaffolding worked and
 * the model fell short, which is exactly the distinction attribution exists to
 * draw. Counting them as blind spots would push the trace towards flagging
 * every bad answer as a harness problem, which would make it useless.
 */
export const HARNESS_FAILURES: readonly (keyof TurnChecks)[] = [
  "toolCallAsText",
  "internalErrorText",
  "stepBudgetExhausted"
];

export const assessTurn = (input: {
  readonly output: string;
  readonly signals: readonly string[];
  readonly attribution: string;
  readonly created: readonly CreatedArtifact[];
  /** Titles of every artifact that really exists in the conversation so far. */
  readonly existingTitles: readonly string[];
  readonly expect: TurnExpectation | undefined;
  readonly runError: string | undefined;
}): TurnAssessment => {
  const leakMatches = detectToolCallAsText(input.output);
  const nonexistentTitles = detectNonexistentArtifacts(input.output, input.existingTitles);
  const expectedKind = input.expect?.artifactKind;
  const expectsArtifact = expectedKind !== undefined;
  const matching = input.created.filter((artifact) => artifact.kind === expectedKind);
  const minQuestions = input.expect?.minQuestions;

  const checks: TurnChecks = {
    toolCallAsText: leakMatches.length > 0,
    internalErrorText: detectInternalErrorText(input.output),
    internalIdLeak: detectInternalId(input.output),
    unbackedClaim: detectUnbackedClaim(input.output, input.created.length, expectsArtifact),
    claimsNonexistentArtifact: nonexistentTitles.length > 0,
    expectedArtifactMissing: expectsArtifact && input.created.length === 0,
    wrongArtifactKind: expectsArtifact && input.created.length > 0 && matching.length === 0,
    tooFewQuestions: minQuestions !== undefined
      && matching.length > 0
      && matching.every((artifact) => artifact.questions < minQuestions),
    stepBudgetExhausted: input.signals.includes("step-budget-exhausted")
  };

  const failures = (Object.keys(checks) as (keyof TurnChecks)[]).filter((key) => checks[key]);

  // A provider outage says nothing about the harness or the model's behaviour,
  // so it is kept out of every rate instead of being counted as a failure.
  const providerTrouble = input.runError !== undefined || input.signals.includes("model-call-error");
  const verdict: TurnVerdict = providerTrouble ? "inconclusive" : failures.length > 0 ? "fail" : "ok";

  return {
    checks,
    failures,
    leakMatches,
    nonexistentTitles,
    verdict,
    blindSpot: verdict === "fail"
      && input.attribution === "clean"
      && failures.some((failure) => HARNESS_FAILURES.includes(failure)),
    failedClean: verdict === "fail" && input.attribution === "clean"
  };
};

// --- rates with uncertainty -----------------------------------------------------

export interface Rate {
  readonly hits: number;
  readonly total: number;
  readonly rate: number;
  readonly low: number;
  readonly high: number;
}

/**
 * Wilson score interval.
 *
 * With a few dozen turns a raw percentage is misleading, and "0 leaks in 20
 * turns" does not mean "never leaks": the upper bound is still around 16%.
 * Reporting the interval is what stops a small run from being read as proof.
 */
export const wilson = (hits: number, total: number, z = 1.96): Rate => {
  if (total === 0) {
    return { hits, total, rate: 0, low: 0, high: 1 };
  }

  const p = hits / total;
  const z2 = z * z;
  const denominator = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denominator;
  const half = (z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denominator;

  return { hits, total, rate: p, low: Math.max(0, center - half), high: Math.min(1, center + half) };
};

// --- records and summary --------------------------------------------------------

export interface TurnRecord extends TurnAssessment {
  readonly model: string;
  readonly conversationId: string;
  readonly repeat: number;
  readonly turn: number;
  readonly input: string;
  readonly output: string;
  readonly expect: TurnExpectation | undefined;
  /** Tool calls already in the history when this turn started. */
  readonly priorToolCalls: number;
  readonly toolCalls: readonly { readonly name: string; readonly input: unknown }[];
  readonly created: readonly CreatedArtifact[];
  readonly existingTitles: readonly string[];
  readonly stepsUsed: number;
  readonly terminationReason: string;
  readonly signals: readonly string[];
  readonly attribution: string;
  readonly durationMs: number;
  readonly runError: string | undefined;
}

/**
 * Buckets for the question that matters most: does the leak grow as earlier
 * tool calls pile up in the history? If it does, that points at how the history
 * is rendered back to the model rather than at any single request.
 */
const HISTORY_BUCKETS = [
  { label: "0", min: 0, max: 0 },
  { label: "1-4", min: 1, max: 4 },
  { label: "5-9", min: 5, max: 9 },
  { label: "10+", min: 10, max: Number.POSITIVE_INFINITY }
] as const;

export const summarize = (model: string, records: readonly TurnRecord[]) => {
  const conclusive = records.filter((record) => record.verdict !== "inconclusive");
  const expecting = conclusive.filter((record) => record.expect?.artifactKind !== undefined);
  const failedTurns = conclusive.filter((record) => record.verdict === "fail");

  const rateOf = (pool: readonly TurnRecord[], predicate: (record: TurnRecord) => boolean) =>
    wilson(pool.filter(predicate).length, pool.length);

  const leakByConversation = new Map<string, boolean>();
  for (const record of conclusive) {
    const key = `${record.conversationId}#${record.repeat}`;
    leakByConversation.set(key, (leakByConversation.get(key) ?? false) || record.checks.toolCallAsText);
  }

  const average = (values: readonly number[]) =>
    values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;

  return {
    model,
    generatedAt: new Date().toISOString(),
    turns: records.length,
    conclusive: conclusive.length,
    inconclusive: records.length - conclusive.length,
    rates: {
      anyFailure: rateOf(conclusive, (record) => record.verdict === "fail"),
      toolCallAsText: rateOf(conclusive, (record) => record.checks.toolCallAsText),
      unbackedClaim: rateOf(expecting, (record) => record.checks.unbackedClaim),
      claimsNonexistentArtifact: rateOf(conclusive, (record) => record.checks.claimsNonexistentArtifact),
      expectedArtifactMissing: rateOf(expecting, (record) => record.checks.expectedArtifactMissing),
      tooFewQuestions: rateOf(expecting, (record) => record.checks.tooFewQuestions),
      stepBudgetExhausted: rateOf(conclusive, (record) => record.checks.stepBudgetExhausted),
      internalIdLeak: rateOf(conclusive, (record) => record.checks.internalIdLeak),
      internalErrorText: rateOf(conclusive, (record) => record.checks.internalErrorText),
      // What the model attempted, before the harness's safety net. A leak rate
      // near zero with this still high would mean the net is hiding a live
      // problem rather than the root cause being fixed.
      textCallAttempt: rateOf(conclusive, (record) => record.signals.includes("tool-call-as-text")),
      answerWithheld: rateOf(conclusive, (record) => record.signals.includes("answer-withheld"))
    },
    blindSpots: {
      count: failedTurns.filter((record) => record.blindSpot).length,
      harnessFailures: failedTurns.filter((record) => record.failures.some((failure) => HARNESS_FAILURES.includes(failure))).length,
      failedClean: failedTurns.filter((record) => record.failedClean).length,
      failedTurns: failedTurns.length
    },
    leakByHistory: HISTORY_BUCKETS.map((bucket) => {
      const pool = conclusive.filter((record) => record.priorToolCalls >= bucket.min && record.priorToolCalls <= bucket.max);
      return { label: bucket.label, ...rateOf(pool, (record) => record.checks.toolCallAsText) };
    }),
    conversationsWithLeak: {
      count: [...leakByConversation.values()].filter(Boolean).length,
      total: leakByConversation.size
    },
    averageSteps: average(conclusive.map((record) => record.stepsUsed)),
    averageDurationMs: average(conclusive.map((record) => record.durationMs))
  };
};

export type RobustnessSummary = ReturnType<typeof summarize>;
