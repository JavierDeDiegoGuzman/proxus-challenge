import assert from "node:assert/strict";
import {
  assessTurn,
  detectInternalId,
  detectNonexistentArtifacts,
  detectToolCallAsText,
  detectUnbackedClaim,
  wilson
} from "./detectors.ts";

/**
 * The detectors are tested against the failures they exist to catch. The first
 * fixture is the text a reviewer received as a final answer while using the
 * tutor, trimmed but otherwise verbatim. The recap fixture comes from the first
 * run of the robustness eval.
 */

const REPORTED_LEAK = `Tool call cli: {"input":"artifacts create '{"kind":"test","title":"Test de física - Mecánica (ETSEIB)","questions":[{"type":"multiple-choice","id":"q1","prompt":"1. La part superior de la cama dreta s\\u2019orienta respecte del tronc d\\u2019una persona mitjan\\u00e7ant tres angles d'Euler (psi, theta, phi)."`;

const RECAP_AFTER_LEAK = [
  "Hoy te he preparado cuatro elementos en tu panel de estudio:",
  "",
  "1. **Quiz de Redes**: 3 preguntas sobre modelos de red y protocolos.",
  "2. **Quiz de Álgebra**: 3 preguntas sobre matrices invertibles y sistemas lineales.",
  "3. **Resumen de Mecánica - Examen ETSEIB**: Una nota de estudio basada en tu examen de física (páginas 1 y 2).",
  "4. **Test Global de Repaso**: Un test de 5 preguntas que mezcla redes, álgebra y física."
].join("\n");

let passed = 0;

const check = (name: string, run: () => void) => {
  run();
  passed++;
  console.log(`  ✓ ${name}`);
};

const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 0.005, `${actual} no está cerca de ${expected}`);

console.log("evals.detectors");

check("detecta la llamada que le llegó al revisor como respuesta", () => {
  assert.ok(detectToolCallAsText(REPORTED_LEAK).length > 0);
});

check("detecta un resultado de tool escrito como texto", () => {
  assert.ok(detectToolCallAsText("Tool result cli: Creado un quiz: \"Redes\".").length > 0);
});

check("detecta un comando de materiales escrito en la respuesta", () => {
  assert.ok(detectToolCallAsText("Voy a mirarlo: materials view redes-fundamentos 1-3").length > 0);
});

check("no confunde una explicación con fórmulas con una fuga", () => {
  assert.equal(detectToolCallAsText("La ecuación normal es $A^T A \\hat{x} = A^T b$ y sale de derivar el error.").length, 0);
});

check("no confunde el aviso normal de creación con una fuga", () => {
  assert.equal(detectToolCallAsText("Tienes el quiz de mínimos cuadrados listo en tu panel de estudio.").length, 0);
});

check("decir que el artefacto pedido está creado sin haberlo creado es afirmación sin respaldo", () => {
  assert.equal(detectUnbackedClaim("Te he creado el quiz en tu panel de estudio.", 0, true), true);
  assert.equal(detectUnbackedClaim("Lo tienes listo en tu panel de estudio.", 0, true), true);
});

check("la misma frase con el artefacto creado no es sospechosa", () => {
  assert.equal(detectUnbackedClaim("Te he creado el quiz en tu panel de estudio.", 1, true), false);
});

check("en un turno que no pedía artefacto no se juzga la frase", () => {
  assert.equal(detectUnbackedClaim("Tienes el quiz disponible en tu panel.", 0, false), false);
  assert.equal(detectUnbackedClaim("Te he preparado un resumen aquí abajo:", 0, false), false);
});

check("un resumen que enumera artefactos que no existen se detecta con sus títulos", () => {
  const titles = detectNonexistentArtifacts(RECAP_AFTER_LEAK, ["Quiz de Redes", "Quiz de Álgebra"]);
  assert.deepEqual(titles, ["Resumen de Mecánica - Examen ETSEIB", "Test Global de Repaso"]);
});

check("un resumen verdadero no se marca", () => {
  const truthful = "Hoy te he preparado dos cosas en tu panel de estudio:\n\n1. **Quiz de redes**: 3 preguntas.\n2. **Quiz de Álgebra**: 3 preguntas.";
  assert.deepEqual(detectNonexistentArtifacts(truthful, ["Quiz de Redes", "Quiz de Álgebra"]), []);
});

check("una etiqueta en negrita con el título real en la misma línea no se marca", () => {
  const recap = "Hoy te he creado dos materiales en tu panel de estudio:\n\n1. **Quiz de Redes:** *Fundamentos de redes: OSI, transporte y direccionamiento* (3 preguntas).\n2. **Test inventado:** 20 preguntas.";
  assert.deepEqual(
    detectNonexistentArtifacts(recap, ["Fundamentos de redes: OSI, transporte y direccionamiento"]),
    ["Test inventado:"]
  );
});

check("una explicación con términos en negrita no se confunde con un resumen", () => {
  const explanation = "La diferencia clave:\n\n- **TCP**: orientado a conexión.\n- **UDP**: sin conexión.";
  assert.deepEqual(detectNonexistentArtifacts(explanation, []), []);
});

check("detecta ids internos y no confunde un porcentaje", () => {
  assert.equal(detectInternalId("Abre artifact-3 en el panel."), true);
  assert.equal(detectInternalId("ID: 7b31554a-f294-4dc5-883d-7040324cb30d"), true);
  assert.equal(detectInternalId("El práctico pondera un 35%."), false);
});

check("una fuga con la traza en clean es un fallo y un punto ciego", () => {
  const assessment = assessTurn({
    output: REPORTED_LEAK,
    signals: [],
    attribution: "clean",
    created: [],
    existingTitles: [],
    expect: { artifactKind: "test", minQuestions: 15 },
    runError: undefined
  });
  assert.equal(assessment.verdict, "fail");
  assert.equal(assessment.blindSpot, true);
  assert.ok(assessment.failures.includes("toolCallAsText"));
  assert.ok(assessment.failures.includes("expectedArtifactMissing"));
});

check("un fallo del proveedor es inconcluso aunque el texto parezca una fuga", () => {
  const assessment = assessTurn({
    output: REPORTED_LEAK,
    signals: ["model-call-error"],
    attribution: "scaffolding-suspected",
    created: [],
    existingTitles: [],
    expect: undefined,
    runError: undefined
  });
  assert.equal(assessment.verdict, "inconclusive");
});

check("un test con pocas preguntas se marca aunque se haya creado", () => {
  const assessment = assessTurn({
    output: "Tienes el test listo en tu panel de estudio.",
    signals: [],
    attribution: "clean",
    created: [{ kind: "test", title: "Física", questions: 8 }],
    existingTitles: ["Física"],
    expect: { artifactKind: "test", minQuestions: 15 },
    runError: undefined
  });
  assert.deepEqual(assessment.failures, ["tooFewQuestions"]);
});

check("wilson: 0 de 20 no significa que nunca pase", () => {
  const rate = wilson(0, 20);
  near(rate.low, 0);
  near(rate.high, 0.1611);
});

check("wilson: 10 de 20 da un intervalo simétrico", () => {
  const rate = wilson(10, 20);
  near(rate.low, 0.2993);
  near(rate.high, 0.7007);
});

console.log(`\n  ${passed} assertions passed`);
