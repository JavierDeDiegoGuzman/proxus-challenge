import { readFileSync } from "node:fs";
import { assessTurn, summarize, type TurnRecord } from "../src/domain/agents/academic-tutor/evals/detectors.ts";

/**
 * Re-scores a stored `turns.jsonl` with the current detectors.
 *
 * A before/after comparison is only fair if both sides are judged by the same
 * rules. Every turn keeps its raw output, signals and created artifacts, so an
 * old run can be re-assessed instead of trusting the verdicts it was saved with.
 *
 * Usage: node --import tsx scripts/resummarize.ts <turns.jsonl> <model>
 */

const [file, model] = process.argv.slice(2);
if (file === undefined || model === undefined) {
  console.error("uso: resummarize.ts <turns.jsonl> <modelo>");
  process.exit(1);
}

const records = readFileSync(file, "utf8")
  .split("\n")
  .filter((line) => line.trim().length > 0)
  .map((line) => JSON.parse(line) as TurnRecord)
  .map((record): TurnRecord => ({
    ...record,
    ...assessTurn({
      output: record.output,
      signals: record.signals,
      attribution: record.attribution,
      created: record.created,
      existingTitles: record.existingTitles ?? [],
      expect: record.expect,
      runError: record.runError
    })
  }));

process.stdout.write(JSON.stringify(summarize(model, records)));
