import assert from "node:assert/strict";
import test from "node:test";
import { extractOpenJson } from "../src/domain/practice/open-practice.ts";

test("la generación abierta conserva el array JSON aunque contenga objetos", () => {
  const response = `\`\`\`json
[{"objective":"Objetivo","prompt":"Pregunta","essential":["Idea"],"optional":[],"contradictions":[],"pages":[1]}]
\`\`\``;
  assert.deepEqual(JSON.parse(extractOpenJson(response, "array")), [
    {
      objective: "Objetivo",
      prompt: "Pregunta",
      essential: ["Idea"],
      optional: [],
      contradictions: [],
      pages: [1],
    },
  ]);
});

test("la evaluación abierta sigue extrayendo su objeto JSON", () => {
  const response = 'Resultado: {"score":8,"level":"complete"}';
  assert.deepEqual(JSON.parse(extractOpenJson(response, "object")), {
    score: 8,
    level: "complete",
  });
});
