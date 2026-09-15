import { strict as assert } from "node:assert";
import { repairInvalidQuoteEscapes, repairJsonPayload } from "./json-payload.ts";

/**
 * Deterministic tests for the JSON repair applied to artifact payloads.
 *
 * These come from a real failure: asked for a Python quiz, the tutor wrote a
 * question containing `<class 'int'>` and escaped the apostrophes. JSON has no
 * escape for a single quote, so parsing died on content that was otherwise
 * correct and the agent spent extra steps retrying.
 */

let passed = 0;
const check = (name: string, assertion: () => void) => {
  assertion();
  passed++;
  console.log(`  ✓ ${name}`);
};

console.log("harness.json-payload.repairInvalidQuoteEscapes");

check("leaves valid JSON untouched", () => {
  const json = '{"kind":"note","title":"Bucles","markdown":"# Bucles"}';
  assert.equal(repairInvalidQuoteEscapes(json), json);
});

// The regression: an escaped apostrophe is not legal JSON, so it is rewritten.
check("repairs an escaped single quote so the payload parses", () => {
  const broken = '{"text":"<class \\\'int\\\'>"}';
  assert.throws(() => JSON.parse(broken));

  const repaired = repairInvalidQuoteEscapes(broken);
  assert.equal(JSON.parse(repaired).text, "<class 'int'>");
});

check("keeps escaped double quotes working", () => {
  const json = '{"text":"dijo \\"hola\\""}';
  assert.equal(JSON.parse(repairInvalidQuoteEscapes(json)).text, 'dijo "hola"');
});

check("does not corrupt an escaped backslash before a quote", () => {
  // JSON source for a value that is a literal backslash followed by a quote.
  const json = '{"text":"ruta\\\\\\" fin"}';
  const expected = JSON.parse(json).text;
  assert.equal(JSON.parse(repairInvalidQuoteEscapes(json)).text, expected);
});

check("repairs several escaped apostrophes in one payload", () => {
  const broken = '{"a":"<class \\\'int\\\'>","b":"<class \\\'float\\\'>"}';
  const parsed = JSON.parse(repairInvalidQuoteEscapes(broken));
  assert.equal(parsed.a, "<class 'int'>");
  assert.equal(parsed.b, "<class 'float'>");
});

console.log("harness.json-payload.repairJsonPayload (LaTeX)");

// Written in JSON source form: a single backslash in the JSON text is "\\" here.
check("repara una fórmula con un escape inválido para JSON", () => {
  const broken = '{"prompt":"¿Qué representa $\\omega$?"}';
  assert.throws(() => JSON.parse(broken));
  assert.equal(JSON.parse(repairJsonPayload(broken)).prompt, "¿Qué representa $\\omega$?");
});

check("no deja que \\theta se convierta en un tabulador", () => {
  const silent = '{"prompt":"El ángulo $\\theta$ y $\\frac{1}{2}$"}';
  assert.ok(JSON.parse(silent).prompt.includes("\t"), "sin reparar, JSON lo lee como tabulador");
  assert.equal(JSON.parse(repairJsonPayload(silent)).prompt, "El ángulo $\\theta$ y $\\frac{1}{2}$");
});

check("un salto de línea antes de una palabra normal sigue siendo un salto de línea", () => {
  const note = '{"markdown":"# Tema\\nnecesitas repasar\\nEl modelo OSI"}';
  assert.equal(JSON.parse(repairJsonPayload(note)).markdown, "# Tema\nnecesitas repasar\nEl modelo OSI");
});

check("respeta unicode, comillas escapadas y barras ya dobladas", () => {
  const json = '{"a":"for\\u00e7a","b":"dijo \\"hola\\"","c":"$\\\\alpha$"}';
  const parsed = JSON.parse(repairJsonPayload(json));
  assert.equal(parsed.a, "força");
  assert.equal(parsed.b, 'dijo "hola"');
  assert.equal(parsed.c, "$\\alpha$");
});

check("repara delimitadores y espacios de LaTeX", () => {
  const broken = '{"prompt":"$a_n = \\omega^2 \\, r$ y \\(v\\)"}';
  assert.equal(JSON.parse(repairJsonPayload(broken)).prompt, "$a_n = \\omega^2 \\, r$ y \\(v\\)");
});

check("apóstrofo escapado y LaTeX en el mismo payload", () => {
  const broken = '{"prompt":"l\\\'angle $\\psi$"}';
  assert.equal(JSON.parse(repairJsonPayload(broken)).prompt, "l'angle $\\psi$");
});

console.log(`\n  ${passed} assertions passed`);
