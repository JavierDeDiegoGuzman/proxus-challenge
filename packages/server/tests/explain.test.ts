import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Layer } from "effect";
import type { StudyTopic } from "@proxus/shared";
import {
  ExplainEvaluator,
  ExplainEvaluationError,
  ExplainInterlocutor,
  ExplainInterlocutorError,
  ExplainRepository,
  ExplainService,
  ExplainServiceLive,
  openingQuestion,
  recoverSocraticReply,
} from "../src/domain/explain/explain.ts";
import {
  StudyGenerator,
  StudyRepository,
  type StoredStudyAggregate,
} from "../src/domain/study/study.ts";
import { TopicRepository } from "../src/domain/topics/topic.ts";
import { FileExplainRepository } from "../src/infra/explain/file-explain-repository.ts";

const topic: StudyTopic = {
  schemaVersion: 1,
  revision: 1,
  id: "topic-explain",
  title: "Tema sintético",
  createdAt: "2026-09-08T10:00:00.000Z",
  updatedAt: "2026-09-08T10:00:00.000Z",
  sources: [
    {
      materialId: "synthetic",
      title: "Material",
      fileName: "synthetic.pdf",
      uploadedAt: "2026-09-08T10:00:00.000Z",
      pages: [1],
    },
  ],
};
const study: StoredStudyAggregate = {
  storageVersion: 1,
  revision: 2,
  topicId: topic.id,
  generationRequestId: "study-1",
  attempts: [],
  blocks: [
    {
      id: "block-1",
      title: "Idea principal",
      content: "La idea principal relaciona causa y consecuencia.",
      pages: [1],
      question: {
        id: "q-1",
        kind: "true-false",
        prompt: "¿Hay una relación?",
        options: [
          { id: "a", text: "Sí" },
          { id: "b", text: "No" },
        ],
        correctOptionId: "a",
        explanation: "Sí.",
      },
    },
  ],
};

test("la pregunta inicial se formula desde una idea, no desde el título del bloque", () => {
  assert.equal(
    openingQuestion("La escalabilidad se presenta ante un aumento de usuarios y carga de trabajo."),
    "¿Qué significa la escalabilidad?",
  );
  assert.equal(
    openingQuestion("La escalabilidad horizontal consiste en añadir nodos para repartir trabajo."),
    "¿En qué consiste escalabilidad horizontal?",
  );
});

test("Sócrates conserva el progreso verificado si el modelo devuelve referencias inválidas", () => {
  const progress = {
    version: 1 as const,
    concepts: [],
    questions: [],
  };
  const recovered = recoverSocraticReply(
    JSON.stringify({
      question: "¿Cómo afecta esa decisión cuando aumenta la demanda?",
      progress: {
        version: 1,
        concepts: [
          {
            concept: "coste",
            pages: [99],
            depth: 2,
            status: "addressed",
            studentMessageIds: [],
          },
        ],
        questions: [],
      },
    }),
    progress,
    [1],
  );
  assert.equal(recovered.question, "¿Cómo afecta esa decisión cuando aumenta la demanda?");
  assert.deepEqual(recovered.progress, progress);
});

test("Sócrates mantiene la conversación cuando Gemini responde texto sin JSON", () => {
  const progress = {
    version: 1 as const,
    concepts: [],
    questions: [],
  };
  const recovered = recoverSocraticReply(
    "¿Qué consecuencia tendría esa decisión en un momento de alta demanda?",
    progress,
    [1],
  );
  assert.equal(
    recovered.question,
    "¿Qué consecuencia tendría esa decisión en un momento de alta demanda?",
  );
  assert.deepEqual(recovered.progress, progress);
});

async function setup(
  t: test.TestContext,
  replies: readonly ("fail" | string)[],
  evaluation: "ok" | "fail" = "ok",
) {
  const directory = await mkdtemp(join(tmpdir(), "proxus-explain-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const repository = await Effect.runPromise(
    FileExplainRepository.make(directory).pipe(Effect.provide(NodeServices.layer)),
  );
  let calls = 0;
  const topicLayer = Layer.succeed(TopicRepository)({
    get: (id) => (id === topic.id ? Effect.succeed(topic) : Effect.die("unknown topic")),
    list: () => Effect.succeed([topic]),
    prepare: () => Effect.die("unused"),
  });
  const studyLayer = Layer.succeed(StudyRepository)({
    get: () => Effect.succeed(study),
    saveGenerated: () => Effect.die("unexpected generation"),
    submit: () => Effect.die("unused"),
  });
  const generatorLayer = Layer.succeed(StudyGenerator)({
    generate: () => Effect.die("unexpected generation"),
  });
  const interlocutorLayer = Layer.succeed(ExplainInterlocutor)({
    reply: ({ history }) => {
      const reply = replies[calls++];
      return reply === "fail"
        ? Effect.fail(new ExplainInterlocutorError({ reason: "simulated outage" }))
        : Effect.succeed({
            question: reply ?? "¿Cómo se relacionan ambas ideas?",
            progress: {
              version: 1 as const,
              concepts: [
                {
                  concept: "relación principal",
                  pages: [1] as [number],
                  depth: 2 as const,
                  status: "addressed" as const,
                  studentMessageIds: history
                    .filter((message) => message.role === "student")
                    .map((message) => message.id),
                },
              ],
              questions: [
                {
                  question: reply ?? "¿Cómo se relacionan ambas ideas?",
                  depth: 2 as const,
                  pages: [1] as [number],
                },
              ],
            },
          });
    },
  });
  const evaluatorLayer = Layer.succeed(ExplainEvaluator)({
    evaluate: ({ requestId, conversationRevision }) =>
      evaluation === "fail"
        ? Effect.fail(new ExplainEvaluationError({ reason: "simulated evaluator outage" }))
        : Effect.succeed({
            requestId,
            conversationRevision,
            strengths: [],
            gaps: [],
            errors: [],
            recommendation: "Repasa la relación principal.",
          }),
  });
  const layer = ExplainServiceLive.pipe(
    Layer.provide(
      Layer.mergeAll(
        topicLayer,
        studyLayer,
        generatorLayer,
        Layer.succeed(ExplainRepository)(repository),
        interlocutorLayer,
        evaluatorLayer,
      ),
    ),
  );
  const service = await Effect.runPromise(ExplainService.pipe(Effect.provide(layer)));
  return { directory, repository, service, calls: () => calls };
}

test("Explain persiste la sesión y no duplica un reintento de mensaje", async (t) => {
  const { directory, service, calls } = await setup(t, [
    "¿Qué consecuencia se deriva de esa causa?",
  ]);
  const started = await Effect.runPromise(
    service.start(topic.id, { requestId: "start-1", blockId: "block-1" }),
  );
  const sent = await Effect.runPromise(
    service.send(topic.id, started.session.id, {
      requestId: "message-1",
      content: "La causa produce una consecuencia.",
      expectedRevision: started.explain.revision,
    }),
  );
  const retried = await Effect.runPromise(
    service.send(topic.id, started.session.id, {
      requestId: "message-1",
      content: "La causa produce una consecuencia.",
      expectedRevision: started.explain.revision,
    }),
  );
  assert.equal(calls(), 1);
  assert.equal(sent.session.messages.length, 3);
  assert.equal(sent.session.messages.at(-1)?.content, "¿Qué consecuencia se deriva de esa causa?");
  assert.equal((sent.session as { progress?: unknown }).progress, undefined);
  assert.equal(retried.session.messages.length, 3);
  const restarted = await Effect.runPromise(
    FileExplainRepository.make(directory).pipe(Effect.provide(NodeServices.layer)),
  );
  const recovered = await Effect.runPromise(restarted.get(topic.id));
  assert.equal(recovered.sessions[0]?.messages.length, 3);
  assert.ok((recovered.sessions[0] as { progress?: unknown }).progress);
  assert.equal(recovered.sessions[0]?.blockVersion, 2);
});

test("un fallo del interlocutor conserva el mensaje y el mismo requestId lo recupera", async (t) => {
  const { service, repository } = await setup(t, ["fail", "Precisa cómo se conectan ambas ideas."]);
  const started = await Effect.runPromise(
    service.start(topic.id, { requestId: "start-1", blockId: "block-1" }),
  );
  const input = {
    requestId: "message-retry",
    content: "Hay una conexión entre las ideas.",
    expectedRevision: started.explain.revision,
  };
  const failed = await Effect.runPromiseExit(service.send(topic.id, started.session.id, input));
  assert.equal(failed._tag, "Failure");
  const savedAfterFailure = await Effect.runPromise(repository.get(topic.id));
  assert.equal(savedAfterFailure.sessions[0]?.messages.length, 2);
  const recovered = await Effect.runPromise(service.send(topic.id, started.session.id, input));
  assert.equal(recovered.session.messages.length, 3);
  assert.equal(recovered.session.messages[1]?.content, input.content);
});

test("Finish explanation guarda, recupera y no duplica el informe", async (t) => {
  const { directory, service } = await setup(t, ["Sigue con la relación."]);
  const started = await Effect.runPromise(
    service.start(topic.id, { requestId: "start-finish", blockId: "block-1" }),
  );
  const sent = await Effect.runPromise(
    service.send(topic.id, started.session.id, {
      requestId: "answer-finish",
      content: "La causa tiene una consecuencia.",
      expectedRevision: started.explain.revision,
    }),
  );
  const finished = await Effect.runPromise(
    service.finish(topic.id, started.session.id, {
      requestId: "finish-1",
      expectedRevision: sent.explain.revision,
    }),
  );
  const retried = await Effect.runPromise(
    service.finish(topic.id, started.session.id, {
      requestId: "finish-1",
      expectedRevision: sent.explain.revision,
    }),
  );
  assert.equal(finished.session.report?.requestId, "finish-1");
  assert.equal(retried.session.report?.requestId, "finish-1");
  const recovered = await Effect.runPromise(
    (
      await Effect.runPromise(
        FileExplainRepository.make(directory).pipe(Effect.provide(NodeServices.layer)),
      )
    ).get(topic.id),
  );
  assert.equal(recovered.sessions[0]?.report?.recommendation, "Repasa la relación principal.");
});

test("un cierre fallido es recuperable y un envío concurrente invalida su revisión", async (t) => {
  const failedSetup = await setup(t, ["Sigue."], "fail");
  const started = await Effect.runPromise(
    failedSetup.service.start(topic.id, { requestId: "start-fail", blockId: "block-1" }),
  );
  const sent = await Effect.runPromise(
    failedSetup.service.send(topic.id, started.session.id, {
      requestId: "answer-fail",
      content: "Una relación.",
      expectedRevision: started.explain.revision,
    }),
  );
  const failed = await Effect.runPromiseExit(
    failedSetup.service.finish(topic.id, started.session.id, {
      requestId: "finish-fail",
      expectedRevision: sent.explain.revision,
    }),
  );
  assert.equal(failed._tag, "Failure");
  assert.equal(
    (await Effect.runPromise(failedSetup.repository.get(topic.id))).sessions[0]?.report,
    null,
  );
  const concurrentSetup = await setup(t, ["Sigue."]);
  const second = await Effect.runPromise(
    concurrentSetup.service.start(topic.id, { requestId: "start-conflict", blockId: "block-1" }),
  );
  const firstAnswer = await Effect.runPromise(
    concurrentSetup.service.send(topic.id, second.session.id, {
      requestId: "answer-one",
      content: "Una relación.",
      expectedRevision: second.explain.revision,
    }),
  );
  await Effect.runPromise(
    concurrentSetup.service.send(topic.id, second.session.id, {
      requestId: "answer-two",
      content: "Otra idea.",
      expectedRevision: firstAnswer.explain.revision,
    }),
  );
  const conflict = await Effect.runPromiseExit(
    concurrentSetup.service.finish(topic.id, second.session.id, {
      requestId: "finish-conflict",
      expectedRevision: firstAnswer.explain.revision,
    }),
  );
  assert.equal(conflict._tag, "Failure");
});
