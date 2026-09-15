import { execFileSync, spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Runs the eval suites once per model and writes a side-by-side summary.
 *
 * A reviewer saw a failure appear with one model, not with another, and more
 * often with a third. A suite run against a single model cannot say anything
 * about that, so model choice becomes a variable of the experiment.
 *
 * One child process per model rather than swapping models in one process: the
 * reported model name is read from the environment at import time, and a fresh
 * process guarantees each result is attributed to the model that produced it.
 * Models run in parallel (PARALLEL=0 to run them one after another); within a
 * model the suites run sequentially.
 *
 * With a baseline run (BASELINE_DIR, by default the most recent run before this
 * one), the summary also shows before and after, with the baseline re-scored by
 * today's detectors so both sides are judged by the same rules.
 */

const list = (value, fallback) =>
  (value ?? fallback).split(",").map((item) => item.trim()).filter((item) => item.length > 0);

const MODELS = list(process.env.MODELS, "gemini-3.5-flash-lite,gemini-2.5-flash,gemini-3.8-flash");
const SUITES = list(process.env.SUITES, "robustness,scenarios");
const REPEATS = process.env.REPEATS ?? "2";
const PARALLEL = process.env.PARALLEL !== "0";

const EVALS = {
  robustness: "src/domain/agents/academic-tutor/evals/harness-robustness.eval.ts",
  scenarios: "src/domain/agents/academic-tutor/evals/scenarios.eval.ts"
};

const MATRIX_ROOT = ".data/evals/matrix";
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const root = resolve(process.env.MATRIX_OUT_DIR ?? join(MATRIX_ROOT, stamp));

const previousRun = () => {
  if (!existsSync(MATRIX_ROOT)) return undefined;
  const runs = readdirSync(MATRIX_ROOT)
    .filter((name) => name < stamp && existsSync(join(MATRIX_ROOT, name, "matrix-summary.json")))
    .sort();
  return runs.length === 0 ? undefined : resolve(MATRIX_ROOT, runs.at(-1));
};

const BASELINE_DIR = process.env.BASELINE_DIR === "none" ? undefined : (process.env.BASELINE_DIR ?? previousRun());

/** A model the key cannot use is recorded as unavailable, not as a failure. */
const preflight = async (model) => {
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GOOGLE_GENERATIVE_AI_API_KEY}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Responde solo: ok" }] }] })
      }
    );
    return { ok: response.ok, status: response.status };
  } catch (error) {
    return { ok: false, status: String(error) };
  }
};

const runSuite = (model, suite, dir) => new Promise((done) => {
  const log = createWriteStream(join(dir, `${suite}.log`));
  const child = spawn(process.execPath, ["--import", "tsx", EVALS[suite]], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      GEMINI_MODEL: model,
      REPEATS,
      EVAL_OUT_DIR: join(dir, "robustness"),
      EVAL_REPORT_PATH: join(dir, "scenarios-report.json")
    }
  });

  // Prefixed per line so parallel models stay readable in one terminal.
  let pending = "";
  const forward = (chunk) => {
    log.write(chunk);
    pending += chunk.toString();
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) process.stdout.write(`[${model} · ${suite}] ${line}\n`);
  };
  child.stdout.on("data", forward);
  child.stderr.on("data", forward);
  child.on("exit", (code) => {
    if (pending.length > 0) process.stdout.write(`[${model} · ${suite}] ${pending}\n`);
    log.end();
    done(code ?? 1);
  });
});

const readJson = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined);

/** Re-scores a stored run with the current detectors. */
const rescore = (turnsFile, model) => {
  if (!existsSync(turnsFile)) return undefined;
  const output = execFileSync(process.execPath, ["--import", "tsx", "scripts/resummarize.ts", turnsFile, model], {
    cwd: process.cwd(),
    maxBuffer: 64 * 1024 * 1024
  });
  return JSON.parse(output.toString());
};

const runModel = async (model) => {
  const dir = join(root, model);
  mkdirSync(dir, { recursive: true });

  const check = await preflight(model);
  if (!check.ok) {
    console.log(`✗ ${model} no disponible con esta clave (${check.status}), se omite`);
    return { model, available: false, status: check.status };
  }

  const exitCodes = {};
  for (const suite of SUITES) {
    console.log(`=== ${model} · ${suite} ===`);
    exitCodes[suite] = await runSuite(model, suite, dir);
  }

  const baselineDir = BASELINE_DIR === undefined ? undefined : join(BASELINE_DIR, model);
  return {
    model,
    available: true,
    exitCodes,
    robustness: rescore(join(dir, "robustness", "turns.jsonl"), model) ?? readJson(join(dir, "robustness", "summary.json")),
    scenarios: readJson(join(dir, "scenarios-report.json")),
    baseline: baselineDir === undefined
      ? undefined
      : {
          dir: baselineDir,
          robustness: rescore(join(baselineDir, "robustness", "turns.jsonl"), model),
          scenarios: readJson(join(baselineDir, "scenarios-report.json"))
        }
  };
};

const percent = (rate) =>
  rate === undefined
    ? "n/a"
    : `${(rate.rate * 100).toFixed(1)}% [${(rate.low * 100).toFixed(1)}, ${(rate.high * 100).toFixed(1)}] (${rate.hits}/${rate.total})`;

const short = (rate) => (rate === undefined ? "n/a" : `${(rate.rate * 100).toFixed(0)}% (${rate.hits}/${rate.total})`);

const main = async () => {
  mkdirSync(root, { recursive: true });
  console.log(`matriz de evals · modelos: ${MODELS.join(", ")} · suites: ${SUITES.join(", ")} · repeticiones: ${REPEATS} · ${PARALLEL ? "en paralelo" : "en serie"}`);
  console.log(`resultados en ${root}`);
  console.log(`línea base: ${BASELINE_DIR ?? "ninguna"}\n`);

  const results = PARALLEL
    ? await Promise.all(MODELS.map(runModel))
    : await MODELS.reduce(async (acc, model) => [...(await acc), await runModel(model)], Promise.resolve([]));

  writeFileSync(join(root, "matrix-summary.json"), `${JSON.stringify(results, null, 2)}\n`, "utf8");

  const lines = [
    `# Matriz de evals · ${stamp}`,
    "",
    `Repeticiones por conversación: ${REPEATS}. Intervalos de Wilson al 95%. Línea base: ${BASELINE_DIR ?? "ninguna"}.`,
    "",
    "## Resultado",
    "",
    "| Modelo | Turnos | Llamada como texto que llega al estudiante | El modelo intenta escribir la llamada (red de seguridad) | Respuesta retenida | Artefacto pedido no creado | Enumera artefactos que no existen | Cualquier fallo | Fallos de harness con traza clean | Escenarios |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"
  ];

  for (const result of results) {
    if (!result.available) {
      lines.push(`| ${result.model} | no disponible (${result.status}) | | | | | | | | |`);
      continue;
    }
    const r = result.robustness;
    const s = result.scenarios;
    lines.push(`| ${[
      result.model,
      r === undefined ? "n/a" : `${r.conclusive} (+${r.inconclusive} inconclusos)`,
      percent(r?.rates.toolCallAsText),
      percent(r?.rates.textCallAttempt),
      percent(r?.rates.answerWithheld),
      percent(r?.rates.expectedArtifactMissing),
      percent(r?.rates.claimsNonexistentArtifact),
      percent(r?.rates.anyFailure),
      r === undefined ? "n/a" : `${r.blindSpots.count} de ${r.blindSpots.harnessFailures}`,
      s === undefined ? "n/a" : `${s.passed}/${s.total}`
    ].join(" | ")} |`);
  }

  const compared = results.filter((result) => result.available && result.baseline?.robustness !== undefined);
  if (compared.length > 0) {
    lines.push("", "## Antes y después", "", "La línea base se vuelve a puntuar con los detectores de hoy, así que las dos columnas se juzgan con las mismas reglas.", "");
    lines.push("| Modelo | Métrica | Antes | Después |", "| --- | --- | --- | --- |");
    for (const result of compared) {
      const before = result.baseline.robustness;
      const after = result.robustness;
      const rows = [
        ["Llamada como texto que llega al estudiante", short(before.rates.toolCallAsText), short(after?.rates.toolCallAsText)],
        ["El modelo intenta escribir la llamada", "sin medir", short(after?.rates.textCallAttempt)],
        ["Artefacto pedido no creado", short(before.rates.expectedArtifactMissing), short(after?.rates.expectedArtifactMissing)],
        ["Enumera artefactos que no existen", short(before.rates.claimsNonexistentArtifact), short(after?.rates.claimsNonexistentArtifact)],
        ["Cualquier fallo", short(before.rates.anyFailure), short(after?.rates.anyFailure)],
        ["Fallos de harness que la traza da por clean", `${before.blindSpots.count} de ${before.blindSpots.harnessFailures}`, after === undefined ? "n/a" : `${after.blindSpots.count} de ${after.blindSpots.harnessFailures}`],
        ["Fallos (cualquiera) con traza clean", `${before.blindSpots.failedClean} de ${before.blindSpots.failedTurns}`, after === undefined ? "n/a" : `${after.blindSpots.failedClean} de ${after.blindSpots.failedTurns}`],
        [
          "Escenarios",
          result.baseline.scenarios === undefined ? "n/a" : `${result.baseline.scenarios.passed}/${result.baseline.scenarios.total}`,
          result.scenarios === undefined ? "n/a" : `${result.scenarios.passed}/${result.scenarios.total}`
        ]
      ];
      for (const [metric, from, to] of rows) lines.push(`| ${result.model} | ${metric} | ${from} | ${to} |`);
    }
  }

  lines.push("", "## Fuga según llamadas previas en el historial", "");
  lines.push("| Modelo | 0 | 1-4 | 5-9 | 10+ |", "| --- | --- | --- | --- | --- |");
  for (const result of results) {
    const buckets = result.robustness?.leakByHistory;
    if (buckets === undefined) continue;
    lines.push(`| ${result.model} | ${buckets.map(percent).join(" | ")} |`);
  }

  writeFileSync(join(root, "matrix-summary.md"), `${lines.join("\n")}\n`, "utf8");
  console.log(`\n${lines.join("\n")}\n`);
  console.log(`resumen: ${join(root, "matrix-summary.md")}`);
};

main();
