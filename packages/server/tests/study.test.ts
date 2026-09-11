import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect } from "effect";
import { FileStudyRepository } from "../src/infra/study/file-study-repository.ts";
import { partitionPages } from "../src/domain/study/study.ts";

test("la partición de lectura cubre todas las páginas sin huecos", () => {
  const pages = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
  const batches = partitionPages(pages, 6);
  assert.deepEqual(batches, [[1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12], [13]]);
  assert.deepEqual(batches.flat(), pages);
});

test("la lectura guiada y sus comprobaciones se conservan tras reiniciar sin regenerarse", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-study-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const make = () =>
    Effect.runPromise(FileStudyRepository.make(directory).pipe(Effect.provide(NodeServices.layer)));
  const repository = await make();
  const blocks = [
    {
      id: "block-1",
      title: "Idea central",
      content: "Una explicación detallada.",
      pages: [1] as [number],
      question: {
        id: "check-1",
        kind: "true-false" as const,
        prompt: "¿Es correcta la idea central?",
        options: [
          { id: "true", text: "Verdadero" },
          { id: "false", text: "Falso" },
        ],
        correctOptionId: "true",
        explanation: "La idea coincide con el bloque.",
      },
    },
  ];
  const generated = await Effect.runPromise(
    repository.saveGenerated("topic-1", "generate-1", blocks),
  );
  assert.equal(generated.created, true);
  const duplicateGeneration = await Effect.runPromise(
    repository.saveGenerated("topic-1", "generate-2", blocks),
  );
  assert.equal(duplicateGeneration.created, false);
  assert.equal(duplicateGeneration.aggregate.blocks.length, 1);
  const answered = await Effect.runPromise(
    repository.submit("topic-1", {
      requestId: "answer-1",
      questionId: "check-1",
      selectedOptionId: "true",
      expectedRevision: generated.aggregate.revision,
      answeredAt: "2026-09-08T10:00:00.000Z",
    }),
  );
  const duplicateAnswer = await Effect.runPromise(
    repository.submit("topic-1", {
      requestId: "answer-1",
      questionId: "check-1",
      selectedOptionId: "true",
      expectedRevision: generated.aggregate.revision,
      answeredAt: "2026-09-08T10:00:00.000Z",
    }),
  );
  assert.equal(duplicateAnswer.attempt.id, answered.attempt.id);
  const restarted = await make();
  const recovered = await Effect.runPromise(restarted.get("topic-1"));
  assert.equal(recovered.blocks.length, 1);
  assert.equal(recovered.attempts.length, 1);
  assert.equal(recovered.attempts[0]?.correct, true);
});

test("una regeneración sustituye la lectura solo después de estar lista", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-study-regenerate-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const repository = await Effect.runPromise(
    FileStudyRepository.make(directory).pipe(Effect.provide(NodeServices.layer)),
  );
  const oldBlock = [
    {
      id: "old",
      title: "Portada",
      content: "Contenido anterior.",
      pages: [1] as [number],
      question: {
        id: "old-q",
        kind: "true-false" as const,
        prompt: "¿Antigua?",
        options: [
          { id: "a", text: "Sí" },
          { id: "b", text: "No" },
        ],
        correctOptionId: "a",
        explanation: "Anterior.",
      },
    },
  ];
  const nextBlock = [
    {
      id: "next",
      title: "Escalabilidad",
      content: "Contenido académico seleccionado.",
      pages: [2] as [number],
      question: {
        id: "next-q",
        kind: "two-options" as const,
        prompt: "¿Nueva?",
        options: [
          { id: "a", text: "Sí" },
          { id: "b", text: "No" },
        ],
        correctOptionId: "a",
        explanation: "Nueva.",
      },
    },
  ];
  const created = await Effect.runPromise(repository.saveGenerated("topic", "first", oldBlock));
  await Effect.runPromise(
    repository.submit("topic", {
      requestId: "answer",
      questionId: "old-q",
      selectedOptionId: "a",
      expectedRevision: created.aggregate.revision,
      answeredAt: "2026-09-09T00:00:00.000Z",
    }),
  );
  const replaced = await Effect.runPromise(
    repository.saveGenerated("topic", "regenerate", nextBlock, { replace: true }),
  );
  assert.equal(replaced.created, true);
  assert.equal(replaced.aggregate.blocks[0]?.title, "Escalabilidad");
  assert.equal(replaced.aggregate.attempts.length, 0);
});
