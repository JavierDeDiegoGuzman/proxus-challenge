/**
 * Repairs an escape models keep producing in JSON passed through the CLI.
 *
 * Payloads travel as JSON inside a quoted CLI argument, and asked for a Python
 * question the model reaches for text like `<class 'int'>` and escapes the
 * apostrophes out of caution. JSON has no `\'` escape, so parsing dies on
 * otherwise valid content and the agent burns steps retrying.
 *
 * Rewriting it is unambiguous rather than a guess: `\'` is never legal JSON, so
 * there is no correct document this could corrupt. Escaped backslashes are
 * matched first so a genuine `\\` before a quote is left alone.
 *
 * The skills also tell the model not to escape apostrophes. This is the
 * fallback for when it does it anyway. Pinned down by `test:unit`.
 */
export const repairInvalidQuoteEscapes = (json: string) =>
  json.replace(/\\\\.|\\'/g, (match) => (match === "\\'" ? "'" : match));

/**
 * LaTeX commands that start with a letter JSON accepts as an escape.
 *
 * `\omega` is invalid JSON and fails loudly. `\theta` is worse: it parses, as a
 * tab followed by "heta", and the student gets a broken formula with no error
 * anywhere. These are the commands where that silent corruption can happen.
 */
const LATEX_ON_ESCAPE_LETTER = new Set([
  "bar", "because", "begin", "beta", "big", "Big", "bigg", "binom", "bmod", "boldsymbol", "bot", "bullet",
  "forall", "frac", "flat", "frown",
  "nabla", "ne", "neg", "neq", "newline", "ni", "not", "notin", "nu",
  "rangle", "rceil", "Re", "rfloor", "rho", "right", "rightarrow", "Rightarrow", "rm",
  "tan", "tanh", "tau", "text", "textbf", "textit", "textrm", "tfrac", "therefore", "theta", "Theta",
  "tilde", "times", "to", "top", "triangle",
  "underbrace", "underline", "union", "uparrow", "Uparrow", "upsilon", "Upsilon"
]);

/**
 * Keeps LaTeX backslashes as backslashes in JSON written by a model.
 *
 * Found by the robustness eval, on the exact request a reviewer made: "crea 20
 * preguntas test de física". The model wrote the formulas with single
 * backslashes (`$\omega$`), the payload failed with "Bad escaped character",
 * and the model spent the whole step budget trying to debug its own escaping,
 * including running `python3` through the CLI. Every failing payload in that
 * run parses after this repair.
 *
 * The rule, in order:
 *  - `\\` and `\uXXXX` are left alone: they are already correct.
 *  - A backslash before anything JSON cannot escape (`\omega`, `\(`, `\,`) is
 *    doubled. Such a document is invalid, so no correct one is changed.
 *  - A backslash before a valid escape letter is doubled only when the word it
 *    starts is a LaTeX command from the list above. `\n` before an ordinary
 *    word stays a line break, which matters for notes written in markdown.
 */
export const repairLatexEscapes = (json: string) =>
  json.replace(/\\\\|\\u[0-9a-fA-F]{4}|\\([a-zA-Z]+)|\\([^"\\/bfnrtu])/g, (match, word: string | undefined, other: string | undefined) => {
    if (word !== undefined) {
      const escapeLetter = "bfnrtu".includes(word[0] ?? "");
      return !escapeLetter || LATEX_ON_ESCAPE_LETTER.has(word) ? `\\\\${word}` : match;
    }

    if (other !== undefined) {
      return `\\\\${other}`;
    }

    return match;
  });

/** Every repair for model-written JSON payloads, in the order they must run. */
export const repairJsonPayload = (json: string) => repairLatexEscapes(repairInvalidQuoteEscapes(json));
