import assert from "node:assert/strict";
import { Prompt } from "effect/unstable/ai";
import { AgentToolkit } from "./harness/harness.ts";
import { promptContents, toResponseParts } from "./gemini.ts";

/**
 * The Gemini adapter, without calling Gemini.
 *
 * The adapter is where tool traffic becomes provider format. It used to drop
 * everything but text and images from the history and keep only the first
 * function call of a response, so these checks pin the translation both ways.
 */

const tools = Object.values(AgentToolkit.tools);

const history = Prompt.make([
  { role: "user", content: "Lista mis materiales" },
  {
    role: "assistant",
    content: [{
      type: "tool-call",
      id: "c1",
      name: "cli",
      params: { input: "materials list" },
      providerExecuted: false,
      options: { google: { thoughtSignature: "firma-1" } }
    }]
  },
  { role: "tool", content: [{ type: "tool-result", id: "c1", name: "cli", isFailure: false, result: "- redes" }] },
  { role: "user", content: [{ type: "file", mediaType: "image/png", data: "data:image/png;base64,AAAA" }] }
]);

let passed = 0;
const check = (name: string, run: () => void) => {
  run();
  passed++;
  console.log(`  ✓ ${name}`);
};

console.log("agents.gemini");

check("una llamada del historial se envía como functionCall con su firma", () => {
  const contents = promptContents(history, "gemini-3.5-flash-lite");
  const model = contents.find((content) => content.role === "model");
  assert.deepEqual(model?.parts, [{ functionCall: { name: "cli", args: { input: "materials list" } }, thoughtSignature: "firma-1" }]);
});

check("un resultado se envía como functionResponse y las imágenes se unen a ese turno", () => {
  const contents = promptContents(history, "gemini-3.5-flash-lite");
  assert.deepEqual(contents.map((content) => content.role), ["user", "model", "user"]);
  const last = contents.at(-1)!;
  assert.deepEqual(last.parts[0], { functionResponse: { name: "cli", response: { result: "- redes" } } });
  assert.ok(last.parts.some((part) => "inlineData" in part));
});

check("en gemini-3 una llamada sin firma lleva la firma de relleno documentada", () => {
  const unsigned = Prompt.make([
    { role: "assistant", content: [{ type: "tool-call", id: "c1", name: "cli", params: { input: "x" }, providerExecuted: false }] }
  ]);
  const modelTurn = (model: string) => promptContents(unsigned, model).find((content) => content.role === "model");
  assert.equal((modelTurn("gemini-3.8-flash")?.parts[0] as { thoughtSignature?: string }).thoughtSignature, "skip_thought_signature_validator");
  assert.equal("thoughtSignature" in (modelTurn("gemini-2.5-flash")?.parts[0] ?? {}), false);
});

check("un historial que empieza con una llamada abre con un turno de usuario", () => {
  const opensWithCall = Prompt.make([
    { role: "assistant", content: [{ type: "tool-call", id: "c1", name: "cli", params: { input: "materials view apuntes 1" }, providerExecuted: false }] },
    { role: "tool", content: [{ type: "tool-result", id: "c1", name: "cli", isFailure: false, result: "El modelo OSI tiene 8 capas." }] },
    { role: "user", content: "¿Cuántas capas tiene el modelo OSI?" }
  ]);
  const contents = promptContents(opensWithCall, "gemini-3.5-flash-lite");
  assert.equal(contents[0]?.role, "user");
  assert.deepEqual(contents.map((content) => content.role), ["user", "model", "user"]);
});

check("no hay texto con formato de llamada en ningún turno enviado", () => {
  const serialized = JSON.stringify(promptContents(history, "gemini-3.5-flash-lite"));
  assert.ok(!/Tool (?:call|result)/.test(serialized));
});

check("se devuelven todas las llamadas de una respuesta, con su firma", () => {
  const parts = toResponseParts([
    { text: "pensando en qué hacer", thought: true },
    { functionCall: { name: "load_skill", args: { name: "use-uploaded-materials" } }, thoughtSignature: "firma-2" },
    { functionCall: { name: "cli", args: { input: "materials list" } } }
  ], tools);
  assert.deepEqual(parts.map((part) => part.type), ["tool-call", "tool-call"]);
  assert.deepEqual(parts[0]?.type === "tool-call" ? parts[0].metadata : undefined, { google: { thoughtSignature: "firma-2" } });
});

check("el razonamiento marcado como thought no llega como respuesta", () => {
  const parts = toResponseParts([
    { text: "El estudiante quiere un quiz, primero cargo la skill", thought: true },
    { text: "Claro, vamos con ello." }
  ], tools);
  assert.deepEqual(parts.map((part) => part.type === "text" ? part.text : part.type), ["Claro, vamos con ello."]);
});

check("una skill llamada como función se reconduce a load_skill", () => {
  const parts = toResponseParts([{ functionCall: { name: "create-study-artifacts", args: {} } }], tools);
  assert.ok(parts[0]?.type === "tool-call" && parts[0].name === "load_skill");
});

console.log(`\n  ${passed} assertions passed`);
