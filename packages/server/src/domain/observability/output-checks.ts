/**
 * Checks on the text an agent is about to hand to the student.
 *
 * They live in observability, not in the evals, because the same check has two
 * jobs: the harness uses it to refuse an answer that is really an unexecuted
 * tool call, and the evals use it to measure how often that happens. One
 * definition keeps the product and its measurement from drifting apart.
 *
 * Every pattern comes from a real failure. The first ones are the literal format
 * the harness used to write tool calls into the history; the rest are the
 * variants models produced once they had learnt to imitate it
 * (`Tool call default_api:cli:`, `Tool call load_skill{name:...}`).
 */

const TOOL_CALL_AS_TEXT: readonly RegExp[] = [
  /\bTool (?:call|result)\b[\s\w:-]{0,40}[:{]/i,
  /\{\s*"input"\s*:\s*"/,
  /\b(?:artifacts|materials|profile)\s+(?:create|submit|show|remember|forget|grade|attempts)\b\s*['"{]?/i,
  /\bmaterials\s+view\s+[\w-]+\s+\d/i,
  /\b(?:artifacts|materials)\s+list\b/i,
  /"kind"\s*:\s*"(?:note|quiz|test)"/,
  /\bload_skill\b/,
  /\bdefault_api\b/
];

export const detectToolCallAsText = (output: string): readonly string[] =>
  TOOL_CALL_AS_TEXT.flatMap((pattern) => {
    const match = pattern.exec(output);
    return match === null ? [] : [match[0]];
  });

/**
 * The answer reproduces a skill's instructions.
 *
 * Seen once in a real run: after loading a skill the model returned the skill
 * text itself as its answer. Matched on the opening of each skill, which is
 * distinctive enough to avoid flagging an answer that merely shares a phrase.
 */
export const detectSkillEcho = (output: string, skillContents: readonly string[]) =>
  skillContents.some((content) => {
    const opening = content.trim().slice(0, 80);
    return opening.length >= 40 && output.includes(opening);
  });
