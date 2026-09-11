import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import * as NodeServices from "@effect/platform-node/NodeServices";
import type { StudyTopic } from "@proxus/shared";
import { Effect, Layer } from "effect";
import {
  PracticeQuestionGenerator,
  PracticeRepository,
  PracticeService,
  PracticeServiceLive,
  buildAdaptiveBatchQueue,
  buildCompletedBatchReview,
  calculateDoubtfulComparison,
  isNonAcademicPracticeDraft,
  scheduleAnswer,
  selectPracticeSourcePages,
  type GeneratedQuestionDraft,
  type StoredPracticeQuestion,
} from "../src/domain/practice/practice.ts";

test("la cola adaptativa cubre todas las preguntas, refuerza Again y es finita", () => {
  const questions = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const signals = new Map<string, readonly ("Again" | "Good")[]>([
    ["a", ["Again", "Again"]],
    ["b", ["Again"]],
    ["c", ["Good"]],
  ]);
  const queue = buildAdaptiveBatchQueue(questions, signals);
  assert.deepEqual([...new Set(queue)], ["a", "b", "c"]);
  assert.equal(queue.filter((id) => id === "a").length, 3);
  assert.equal(queue.filter((id) => id === "b").length, 2);
  assert.equal(queue.filter((id) => id === "c").length, 1);
});

test("el filtro final rechaza preguntas sobre licencias y conserva las académicas", () => {
  assert.equal(
    isNonAcademicPracticeDraft({
      ...draft,
      prompt: "¿Bajo qué licencia se distribuye la documentación?",
    }),
    true,
  );
  assert.equal(
    isNonAcademicPracticeDraft({
      ...draft,
      prompt: "¿Qué mecanismo explica la escalabilidad horizontal?",
    }),
    false,
  );
});

test("la comparación de dudas conserva el denominador y permite notas negativas", () => {
  const comparison = calculateDoubtfulComparison(10, [
    ...Array.from({ length: 4 }, () => ({ correct: true, doubtful: false })),
    { correct: true, doubtful: true },
    { correct: true, doubtful: true },
    { correct: false, doubtful: false },
    { correct: false, doubtful: true },
    { correct: false, doubtful: true },
    { correct: false, doubtful: true },
  ]);
  assert.deepEqual(comparison.withDoubtfulAnswers, { netPoints: 2, grade: 2 });
  assert.deepEqual(comparison.ifDoubtfulWereBlank, { netPoints: 3, grade: 3 });
  assert.equal(comparison.doubtfulNetEffect, -1);
  const noDoubts = calculateDoubtfulComparison(2, [
    { correct: false, doubtful: false },
    { correct: false, doubtful: false },
  ]);
  assert.equal(noDoubts.withDoubtfulAnswers.grade, -10);
  assert.deepEqual(noDoubts.withDoubtfulAnswers, noDoubts.ifDoubtfulWereBlank);
});

test("la corrección final conserva la primera respuesta, la duda y todas las opciones", async (t) => {
  const { repository } = await setup(t);
  const added = await Effect.runPromise(
    repository.addQuestions({
      topicId: topic.id,
      requestId: "review-generation",
      count: 1,
      questions: [question()],
    }),
  );
  const started = await Effect.runPromise(
    repository.startBatch(topic.id, "review-batch", added.aggregate.revision),
  );
  const first = await Effect.runPromise(
    repository.answerBatch(
      topic.id,
      "review-first",
      "b",
      true,
      started.revision,
      "2026-09-07T10:00:00.000Z",
    ),
  );
  const batch = first.aggregate.batches.at(-1)!;
  const review = buildCompletedBatchReview(
    batch,
    first.aggregate.questions,
    first.aggregate.attempts,
  );
  assert.equal(review.length, 1);
  assert.deepEqual(review[0], {
    question: {
      id: "q1",
      version: 1,
      mode: "closed",
      objective: "Distinguir el concepto principal",
      prompt: "¿Cuál es la opción correcta?",
      options: [
        { id: "a", text: "Correcta" },
        { id: "b", text: "Incorrecta" },
      ],
      source: { materialId: "synthetic", title: "Material sintético", pages: [1] },
      createdAt: "2026-09-07T10:00:00.000Z",
    },
    selectedOptionId: "b",
    correctOptionId: "a",
    correct: false,
    doubtful: true,
  });
});

test("una tanda se guarda, avanza de forma atómica y un reintento no duplica el intento", async (t) => {
  const { directory, repository } = await setup(t);
  const added = await Effect.runPromise(
    repository.addQuestions({
      topicId: topic.id,
      requestId: "generation-batch",
      count: 2,
      questions: [question("q1"), question("q2")],
    }),
  );
  const started = await Effect.runPromise(
    repository.startBatch(topic.id, "batch-1", added.aggregate.revision),
  );
  assert.equal(started.batches.at(-1)?.queue.length, 2);
  const first = await Effect.runPromise(
    repository.answerBatch(
      topic.id,
      "batch-answer-1",
      "b",
      true,
      started.revision,
      "2026-09-07T10:00:00.000Z",
    ),
  );
  assert.equal(first.attempt.signal, "Again");
  assert.equal(first.aggregate.attempts.length, 1);
  const duplicate = await Effect.runPromise(
    repository.answerBatch(
      topic.id,
      "batch-answer-1",
      "b",
      true,
      started.revision,
      "2026-09-07T10:00:00.000Z",
    ),
  );
  assert.equal(duplicate.attempt.id, first.attempt.id);
  assert.equal(duplicate.aggregate.revision, first.aggregate.revision);
  const restarted = await Effect.runPromise(
    FilePracticeRepository.make(directory).pipe(Effect.provide(NodeServices.layer)),
  );
  const recovered = await Effect.runPromise(restarted.get(topic.id));
  assert.equal(recovered.batches.at(-1)?.position, 1);
  assert.equal(recovered.attempts.length, 1);
  assert.equal(recovered.attempts[0]?.doubtful, true);
  assert.equal(recovered.attempts[0]?.batchId, recovered.batches.at(-1)?.id);
});

test("una tanda no recupera preguntas editoriales guardadas antes del filtro", async (t) => {
  const { repository } = await setup(t);
  const licenseQuestion = {
    ...question("license-q"),
    prompt: "¿Bajo qué licencia se distribuye la documentación?",
    objective: "Recordar la licencia",
  };
  const added = await Effect.runPromise(
    repository.addQuestions({
      topicId: topic.id,
      requestId: "old-editorial-bank",
      count: 2,
      questions: [licenseQuestion, question("academic-q")],
    }),
  );
  const started = await Effect.runPromise(
    repository.startBatch(topic.id, "filtered-batch", added.aggregate.revision),
  );
  assert.deepEqual(
    started.batches.at(-1)?.queue.map((item) => item.questionId),
    ["academic-q"],
  );
});

test("la comparación de una tanda usa solo la primera respuesta, no el refuerzo", async (t) => {
  const { repository } = await setup(t);
  const added = await Effect.runPromise(
    repository.addQuestions({
      topicId: topic.id,
      requestId: "generation-score",
      count: 1,
      questions: [question()],
    }),
  );
  // A previous Again causes the finite adaptive queue to contain a reinforcement.
  const previous = await Effect.runPromise(
    repository.submitAnswer({
      topicId: topic.id,
      requestId: "previous-again",
      questionId: "q1",
      questionVersion: 1,
      selectedOptionId: "b",
      expectedRevision: added.aggregate.revision,
      answeredAt: "2026-09-07T09:00:00.000Z",
    }),
  );
  const started = await Effect.runPromise(
    repository.startBatch(topic.id, "batch-score", previous.aggregate.revision),
  );
  const first = await Effect.runPromise(
    repository.answerBatch(
      topic.id,
      "batch-score-answer-1",
      "b",
      true,
      started.revision,
      "2026-09-07T10:00:00.000Z",
    ),
  );
  const reinforced = await Effect.runPromise(
    repository.answerBatch(
      topic.id,
      "batch-score-answer-2",
      "a",
      false,
      first.aggregate.revision,
      "2026-09-07T10:01:00.000Z",
    ),
  );
  const batch = reinforced.aggregate.batches.at(-1)!;
  const answers = reinforced.aggregate.attempts
    .filter((attempt) => attempt.batchId === batch.id)
    .filter(
      (attempt, index, all) =>
        all.findIndex((other) => other.questionId === attempt.questionId) === index,
    )
    .map((attempt) => ({ correct: attempt.correct, doubtful: attempt.doubtful! }));
  const comparison = calculateDoubtfulComparison(1, answers);
  assert.equal(comparison.withDoubtfulAnswers.netPoints, -1);
  assert.equal(comparison.ifDoubtfulWereBlank.netPoints, 0);
});
import { TopicRepository } from "../src/domain/topics/topic.ts";
import { FilePracticeRepository } from "../src/infra/practice/file-practice-repository.ts";

test("cada nueva tanda de práctica avanza por las páginas del tema", () => {
  const pages = [1, 2, 3, 4, 5, 6];
  assert.deepEqual(selectPracticeSourcePages(pages, 3, 0), [1, 2, 3]);
  assert.deepEqual(selectPracticeSourcePages(pages, 3, 3), [4, 5, 6]);
  assert.deepEqual(selectPracticeSourcePages(pages, 3, 6), [1, 2, 3]);
});

const topic: StudyTopic = {
  schemaVersion: 1,
  revision: 1,
  id: "topic-1",
  title: "Tema sintético",
  createdAt: "2026-09-07T09:00:00.000Z",
  updatedAt: "2026-09-07T09:00:00.000Z",
  sources: [
    {
      materialId: "synthetic",
      title: "Material sintético",
      fileName: "synthetic.pdf",
      uploadedAt: "2026-09-07T08:00:00.000Z",
      pages: [1, 2],
    },
  ],
};

const question = (id = "q1"): StoredPracticeQuestion => ({
  id,
  version: 1,
  mode: "closed",
  objective: "Distinguir el concepto principal",
  prompt: "¿Cuál es la opción correcta?",
  options: [
    { id: "a", text: "Correcta" },
    { id: "b", text: "Incorrecta" },
  ],
  correctOptionId: "a",
  explanation: "La opción A coincide con la fuente.",
  source: { materialId: "synthetic", title: "Material sintético", pages: [1] },
  createdAt: "2026-09-07T10:00:00.000Z",
});

const draft: GeneratedQuestionDraft = {
  objective: question().objective,
  prompt: question().prompt,
  options: question().options,
  correctOptionId: "a",
  explanation: question().explanation,
  pages: [1],
};

async function setup(t: test.TestContext) {
  const directory = await mkdtemp(join(tmpdir(), "proxus-practice-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const repository = await Effect.runPromise(
    FilePracticeRepository.make(directory).pipe(Effect.provide(NodeServices.layer)),
  );
  return { directory, repository };
}

test("FSRS convierte una respuesta nueva correcta en Good con una fecha futura reproducible", () => {
  const now = new Date("2026-09-07T10:00:00.000Z");
  const first = scheduleAnswer(question(), undefined, true, now);
  const second = scheduleAnswer(question(), undefined, true, now);
  assert.equal(first.kind, "recommended");
  assert.equal(first.scheduleApplied, true);
  assert.equal(first.review.algorithm, "ts-fsrs@5.4.2");
  assert.equal(first.review.requestedRetention, 0.9);
  assert.equal(first.review.due, second.review.due);
  assert.ok(new Date(first.review.due).getTime() > now.getTime());
});

test("FSRS registra Again y reacciona a un fallo posterior a un acierto", () => {
  const firstAt = new Date("2026-09-07T10:00:00.000Z");
  const good = scheduleAnswer(question(), undefined, true, firstAt);
  const failedAt = new Date(good.review.due);
  const again = scheduleAnswer(question(), good.review, false, failedAt);
  assert.equal(again.kind, "recommended");
  assert.equal(again.scheduleApplied, true);
  assert.equal(again.review.lapses >= good.review.lapses, true);
  assert.ok(new Date(again.review.due).getTime() >= failedAt.getTime());
});

test("un Good adelantado se guarda como práctica extra sin mover la fecha", () => {
  const initial = scheduleAnswer(question(), undefined, true, new Date("2026-09-07T10:00:00.000Z"));
  const extra = scheduleAnswer(
    question(),
    initial.review,
    true,
    new Date("2026-09-07T10:00:30.000Z"),
  );
  assert.equal(extra.kind, "extra");
  assert.equal(extra.scheduleApplied, false);
  assert.equal(extra.review.due, initial.review.due);
});

test("un Again adelantado sí actualiza FSRS", () => {
  const initial = scheduleAnswer(question(), undefined, true, new Date("2026-09-07T10:00:00.000Z"));
  const extra = scheduleAnswer(
    question(),
    initial.review,
    false,
    new Date("2026-09-07T10:00:30.000Z"),
  );
  assert.equal(extra.kind, "extra");
  assert.equal(extra.scheduleApplied, true);
  assert.notEqual(extra.review.due, initial.review.due);
});

test("reenviar la misma respuesta no duplica intentos ni aplica dos veces el calendario", async (t) => {
  const { repository } = await setup(t);
  const added = await Effect.runPromise(
    repository.addQuestions({
      topicId: topic.id,
      requestId: "generation-1",
      count: 1,
      questions: [question()],
    }),
  );
  const input = {
    topicId: topic.id,
    requestId: "answer-1",
    questionId: "q1",
    questionVersion: 1,
    selectedOptionId: "a",
    expectedRevision: added.aggregate.revision,
    answeredAt: "2026-09-07T10:00:00.000Z",
  };
  const first = await Effect.runPromise(repository.submitAnswer(input));
  const duplicate = await Effect.runPromise(repository.submitAnswer(input));
  assert.equal(duplicate.attempt.id, first.attempt.id);
  assert.equal(duplicate.aggregate.revision, first.aggregate.revision);
  assert.equal(duplicate.aggregate.attempts.length, 1);
  assert.equal(duplicate.aggregate.reviews[0]?.due, first.aggregate.reviews[0]?.due);
});

test("dos pestañas con una revisión antigua no pisan el progreso", async (t) => {
  const { repository } = await setup(t);
  const added = await Effect.runPromise(
    repository.addQuestions({
      topicId: topic.id,
      requestId: "generation-1",
      count: 1,
      questions: [question()],
    }),
  );
  await Effect.runPromise(
    repository.submitAnswer({
      topicId: topic.id,
      requestId: "answer-1",
      questionId: "q1",
      questionVersion: 1,
      selectedOptionId: "a",
      expectedRevision: added.aggregate.revision,
      answeredAt: "2026-09-07T10:00:00.000Z",
    }),
  );
  const error = await Effect.runPromiseExit(
    repository.submitAnswer({
      topicId: topic.id,
      requestId: "answer-2",
      questionId: "q1",
      questionVersion: 1,
      selectedOptionId: "b",
      expectedRevision: added.aggregate.revision,
      answeredAt: "2026-09-07T10:00:30.000Z",
    }),
  );
  assert.equal(error._tag, "Failure");
  if (error._tag === "Failure") assert.match(String(error.cause), /PracticeRevisionConflict/);
});

test("reiniciar el repositorio conserva preguntas, intentos y próxima fecha", async (t) => {
  const { directory, repository } = await setup(t);
  const added = await Effect.runPromise(
    repository.addQuestions({
      topicId: topic.id,
      requestId: "generation-1",
      count: 1,
      questions: [question()],
    }),
  );
  const answered = await Effect.runPromise(
    repository.submitAnswer({
      topicId: topic.id,
      requestId: "answer-1",
      questionId: "q1",
      questionVersion: 1,
      selectedOptionId: "a",
      expectedRevision: added.aggregate.revision,
      answeredAt: "2026-09-07T10:00:00.000Z",
    }),
  );
  const restarted = await Effect.runPromise(
    FilePracticeRepository.make(directory).pipe(Effect.provide(NodeServices.layer)),
  );
  const recovered = await Effect.runPromise(restarted.get(topic.id));
  assert.equal(recovered.questions.length, 1);
  assert.equal(recovered.attempts.length, 1);
  assert.equal(recovered.reviews[0]?.due, answered.aggregate.reviews[0]?.due);
  assert.equal(
    JSON.parse(await readFile(join(directory, "topic-1.json"), "utf8")).storageVersion,
    3,
  );
});

test("migra práctica abierta al agregado sin alterar el archivo heredado ni duplicar historial", async (t) => {
  const { directory } = await setup(t);
  const legacyDirectory = join(directory, "legacy-open");
  await mkdir(legacyDirectory, { recursive: true });
  const legacy = {
    revision: 4,
    generationRequests: [{ requestId: "open-generation-1", count: 1, questionIds: ["open-q1"] }],
    questions: [
      {
        id: "open-q1",
        version: 1,
        mode: "open",
        objective: "Explicar el concepto",
        prompt: "Explica el concepto principal.",
        source: { materialId: "synthetic", title: "Material sintético", pages: [1] },
        createdAt: "2026-09-07T10:00:00.000Z",
        rubric: {
          essential: ["La idea esencial"],
          optional: [],
          contradictions: [],
          references: [1],
        },
      },
    ],
    attempts: [
      {
        id: "open-attempt-1",
        requestId: "open-answer-1",
        questionId: "open-q1",
        questionVersion: 1,
        answer: "La idea esencial.",
        answeredAt: "2026-09-07T10:01:00.000Z",
        evaluation: {
          status: "evaluated",
          level: "complete",
          covered: ["La idea esencial"],
          missing: [],
          corrections: [],
          summary: "Respuesta suficiente.",
        },
        signal: "Good",
        dueAfter: "2026-09-08T10:01:00.000Z",
        kind: "recommended",
        scheduleApplied: true,
      },
    ],
    reviews: [],
  };
  const legacyFile = join(legacyDirectory, "topic-1.json");
  const original = `${JSON.stringify(legacy, null, 2)}\n`;
  await writeFile(legacyFile, original);
  const repository = await Effect.runPromise(
    FilePracticeRepository.make(directory, legacyDirectory).pipe(
      Effect.provide(NodeServices.layer),
    ),
  );
  const migrated = await Effect.runPromise(repository.getOpen(topic.id));
  assert.equal(migrated.revision, 4);
  assert.equal(migrated.open.questions.length, 1);
  assert.equal(migrated.open.attempts.length, 1);
  assert.equal(migrated.open.attempts[0]?.id, "open-attempt-1");
  assert.equal(await readFile(legacyFile, "utf8"), original);
  const restarted = await Effect.runPromise(
    FilePracticeRepository.make(directory, legacyDirectory).pipe(
      Effect.provide(NodeServices.layer),
    ),
  );
  const recovered = await Effect.runPromise(restarted.getOpen(topic.id));
  assert.equal(recovered.open.questions.length, 1);
  assert.equal(recovered.open.attempts.length, 1);
  const repeated = await Effect.runPromise(
    FilePracticeRepository.make(directory, legacyDirectory).pipe(
      Effect.provide(NodeServices.layer),
    ),
  );
  const afterRepeatedMigration = await Effect.runPromise(repeated.getOpen(topic.id));
  assert.equal(afterRepeatedMigration.open.generationRequests.length, 1);
  assert.equal(afterRepeatedMigration.open.questions.length, 1);
  assert.equal(afterRepeatedMigration.open.attempts.length, 1);
  const stored = JSON.parse(await readFile(join(directory, "topic-1.json"), "utf8"));
  assert.equal(stored.storageVersion, 3);
  assert.equal(stored.open.attempts.length, 1);
});

test("el servicio crea preguntas mediante el generador y no exige introducir tarjetas a mano", async (t) => {
  const { repository } = await setup(t);
  let calls = 0;
  const topicLayer = Layer.succeed(TopicRepository)({
    prepare: () => Effect.die("unused"),
    get: (id) => (id === topic.id ? Effect.succeed(topic) : Effect.die("unknown topic")),
    list: () => Effect.succeed([topic]),
  });
  const generatorLayer = Layer.succeed(PracticeQuestionGenerator)({
    generate: (_topic, count) => {
      calls++;
      return Effect.succeed(Array.from({ length: count }, () => draft));
    },
  });
  const layer = PracticeServiceLive.pipe(
    Layer.provide(
      Layer.mergeAll(topicLayer, Layer.succeed(PracticeRepository)(repository), generatorLayer),
    ),
  );
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const service = yield* PracticeService;
      return yield* service.generate(topic.id, { requestId: "generate-through-service", count: 3 });
    }).pipe(Effect.provide(layer)),
  );
  assert.equal(calls, 1);
  assert.equal(result.created, true);
  assert.equal(result.practice.questions.length, 3);
  assert.equal(result.practice.recommended.length, 3);
  assert.equal("correctOptionId" in result.practice.questions[0]!, false);
});
