import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Deferred, Effect, Fiber, Layer, Schema, Stream } from "effect";
import { TestClock } from "effect/testing";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { HttpRouter } from "effect/unstable/http";
import { AiError, LanguageModel, Response } from "effect/unstable/ai";
import { TutorChatRequest, PublicArtifact } from "@proxus/shared";
import { ArtifactRepository } from "../src/domain/artifacts/artifact.ts";
import { FileArtifactRepository } from "../src/infra/artifacts/file-artifact-repository.ts";
import { MaterialRepository, MaterialNotFound } from "../src/domain/materials/material.ts";
import { MaterialDeletionService } from "../src/domain/materials/material-deletion.ts";
import { DailyCloseService } from "../src/domain/daily-close/daily-close.ts";
import {
  TutorChatService,
  TutorChatServiceLive,
} from "../src/domain/agents/academic-tutor/tutor-chat-service.ts";
import { AgentHarness, AgentSession, execute } from "../src/domain/agents/harness/index.ts";
import { makeArtifactCommands } from "../src/domain/agents/academic-tutor/artifact-commands.ts";
import { ApiRoutes, TutorStreamRoute } from "../src/transport/http/server.ts";
import { TopicPreparationServiceLive, TopicRepository } from "../src/domain/topics/topic.ts";
import { FileTopicRepository } from "../src/infra/topics/file-topic-repository.ts";
import { unusedPracticeServiceLayer } from "./practice-fixture.ts";
import { ExplainService } from "../src/domain/explain/explain.ts";
import { FinalExamService } from "../src/domain/final-exam/final-exam.ts";
import { TranscriptionService } from "../src/domain/explain/transcription.ts";

const quiz = {
  kind: "quiz",
  title: "Integration",
  questions: [
    {
      type: "multiple-choice",
      id: "q1",
      prompt: "Choose",
      options: [
        { id: "a", text: "A" },
        { id: "b", text: "B" },
      ],
      correctOptionId: "a",
      explanation: "PRIVATE_EXPLANATION",
    },
    {
      type: "true-false",
      id: "q2",
      prompt: "True?",
      correctAnswer: true,
      explanation: "PRIVATE_EXPLANATION",
    },
  ],
} as const;
const answers = [
  { questionType: "multiple-choice", questionId: "q1", selectedOptionId: "a" },
  { questionType: "true-false", questionId: "q2", answer: false },
] as const;
const materialLayer = Layer.succeed(MaterialRepository)({
  list: () => Effect.succeed([]),
  get: (id) => Effect.fail(new MaterialNotFound({ materialId: id })),
  remove: (id) => Effect.fail(new MaterialNotFound({ materialId: id })),
  renderPages: (id) => Effect.fail(new MaterialNotFound({ materialId: id })),
});
const textPart = (text: string) => [Response.makePart("text", { text })];
const callPart = (input: string) => [
  Response.makePart("tool-call", {
    id: crypto.randomUUID(),
    name: "cli",
    params: { input },
    providerExecuted: false,
  }),
];
const modelLayer = (generate: () => Effect.Effect<Array<Response.PartEncoded>, AiError.AiError>) =>
  Layer.effect(LanguageModel.LanguageModel)(
    LanguageModel.make({
      generateText: () => Effect.suspend(generate),
      streamText: () => Stream.empty,
    }),
  );
const modelFailure = () =>
  Effect.fail(
    AiError.make({
      module: "test",
      method: "generateText",
      reason: new AiError.UnknownError({ description: "PRIVATE_PROVIDER_ERROR" }),
    }),
  );

async function setup(
  t: { after: (fn: () => Promise<void>) => void },
  model = modelLayer(() => Effect.succeed(textPart("Hola"))),
) {
  const dir = await mkdtemp(join(tmpdir(), "proxus-delivery-"));
  const repo = await Effect.runPromise(
    FileArtifactRepository.make(dir).pipe(Effect.provide(NodeServices.layer)),
  );
  const topicRepo = await Effect.runPromise(
    FileTopicRepository.make(join(dir, "topics")).pipe(Effect.provide(NodeServices.layer)),
  );
  const repositories = Layer.mergeAll(
    materialLayer,
    Layer.succeed(ArtifactRepository)(repo),
    Layer.succeed(TopicRepository)(topicRepo),
  );
  const domain = Layer.mergeAll(
    TutorChatServiceLive.pipe(Layer.provide(repositories)),
    TopicPreparationServiceLive.pipe(Layer.provide(repositories)),
    model,
    repositories,
    unusedPracticeServiceLayer,
    Layer.succeed(MaterialDeletionService)({ remove: () => Effect.die("unused") }),
    Layer.succeed(DailyCloseService)({
      get: () => Effect.succeed({ last: null, history: [] }),
      save: () => Effect.succeed({ last: null, history: [] }),
      pending: () => Effect.succeed({ pending: null }),
      resume: () => Effect.succeed({ last: null, history: [] }),
      dismiss: () => Effect.succeed({ last: null, history: [] }),
    }),
    Layer.succeed(ExplainService)({
      get: () => Effect.die("unused"),
      start: () => Effect.die("unused"),
      send: () => Effect.die("unused"),
      finish: () => Effect.die("unused"),
    }),
    Layer.succeed(TranscriptionService)({
      transcribe: () => Effect.die("unused"),
    }),
    Layer.succeed(FinalExamService)({
      preview: () => Effect.die("unused"),
      create: () => Effect.die("unused"),
      get: () => Effect.die("unused"),
      answer: () => Effect.die("unused"),
      finish: () => Effect.die("unused"),
    }),
  );
  const app = HttpRouter.toWebHandler(
    Layer.mergeAll(ApiRoutes, TutorStreamRoute).pipe(
      Layer.provide(domain),
      Layer.provide(NodeHttpServer.layerHttpServices),
    ),
    { disableLogger: true },
  );
  t.after(async () => {
    await app.dispose();
    await rm(dir, { recursive: true, force: true });
  });
  const request = (path: string, payload?: unknown) =>
    app.handler(
      new Request(
        `http://localhost/api/${path}`,
        payload === undefined
          ? {}
          : {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            },
      ),
      {} as never,
    );
  return { dir, repo, request, domain };
}

test("HTTP/persistence: public detail, full grading, invalid submissions leave no files, restart", async (t) => {
  const { dir, repo, request } = await setup(t);
  const artifact = await Effect.runPromise(repo.createArtifact(quiz));
  const detail = await request(`artifacts/${artifact.id}`);
  assert.equal(detail.status, 200);
  const publicJson = await detail.json();
  Schema.decodeUnknownSync(PublicArtifact)(publicJson);
  assert.doesNotMatch(
    JSON.stringify(publicJson),
    /correctOptionId|correctAnswer|expectedAnswer|explanation/,
  );
  assert.equal((await request("artifacts/missing")).status, 404);
  assert.equal((await request("materials/missing")).status, 404);
  for (const invalid of [
    [],
    [answers[0]],
    [answers[0], answers[0]],
    [{ ...answers[0], selectedOptionId: "missing" }, answers[1]],
    [{ ...answers[0], questionId: "missing" }, answers[1]],
  ]) {
    const response = await request(`artifacts/${artifact.id}/submit`, {
      artifactKind: "quiz",
      artifactId: artifact.id,
      answers: invalid,
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json())._tag, "InvalidRequestError");
    assert.deepEqual(await Effect.runPromise(repo.listAttempts()), []);
  }
  const response = await request(`artifacts/${artifact.id}/submit`, {
    artifactKind: "quiz",
    artifactId: artifact.id,
    answers,
  });
  assert.equal(response.status, 200);
  const graded = await response.json();
  assert.equal(graded.score, 1);
  assert.equal(graded.maxScore, 2);
  assert.equal(graded.corrections[0].correctOptionId, "a");
  const restarted = await Effect.runPromise(
    FileArtifactRepository.make(dir).pipe(Effect.provide(NodeServices.layer)),
  );
  assert.deepEqual(await Effect.runPromise(restarted.getAttempt(graded.id)), graded);
  assert.equal((await readdir(join(dir, "attempts"))).length, 1);
  await assert.rejects(Effect.runPromise(repo.createArtifact({ ...quiz, questions: [] })));
  assert.equal((await readdir(join(dir, "artifacts"))).length, 1);
  // Legacy incoherent files can still be read, but cannot receive new invalid attempts.
  await writeFile(
    join(dir, "artifacts", "legacy.json"),
    JSON.stringify({ ...quiz, id: "legacy", questions: [] }),
  );
  assert.equal((await request("artifacts/legacy")).status, 200);
  assert.equal(
    (
      await request("artifacts/legacy/submit", {
        artifactKind: "quiz",
        artifactId: "legacy",
        answers: [],
      })
    ).status,
    400,
  );
});

test("commands fail as failures, including toolkit isFailure", async (t) => {
  let calls = 0;
  const model = modelLayer(() =>
    Effect.succeed(calls++ === 0 ? callPart("artifacts show missing") : textPart("No existe")),
  );
  const { repo, domain } = await setup(t, model);
  await assert.rejects(
    Effect.runPromise(execute([makeArtifactCommands(repo)], "artifacts show missing")),
    /Artifact not found/,
  );
  const events = await Effect.runPromise(
    Effect.gen(function* () {
      const tutor = yield* TutorChatService;
      return yield* Stream.runCollect(tutor.streamMessage({ input: "show", messages: [] }));
    }).pipe(Effect.provide(domain)),
  );
  assert.ok(
    events.some(
      (e) => e.type === "message" && e.message.role === "tool-result" && e.message.isFailure,
    ),
    JSON.stringify(events),
  );
});

test("artifact command resolves a textual solution to the existing option id", async (t) => {
  const { repo } = await setup(t);
  const input = {
    kind: "quiz",
    title: "Text solution",
    questions: [
      {
        type: "multiple-choice",
        id: "q1",
        prompt: "Choose",
        options: [
          { id: "option-a", text: "Alpha" },
          { id: "option-b", text: "Beta" },
        ],
        correctOptionId: "Alpha",
        explanation: "Alpha is correct",
      },
    ],
  };

  await Effect.runPromise(
    execute([makeArtifactCommands(repo)], `artifacts create '${JSON.stringify(input)}'`),
  );
  const [created] = await Effect.runPromise(repo.listArtifacts({ kind: "quiz" }));
  assert.ok(created);
  const artifact = await Effect.runPromise(repo.getArtifact(created.id));
  assert.equal(artifact.kind, "quiz");
  if (artifact.kind === "quiz") {
    const question = artifact.questions[0];
    assert.equal(question?.type, "multiple-choice");
    if (question?.type === "multiple-choice") assert.equal(question.correctOptionId, "option-a");
  }
});

test("HTTP and NDJSON distinguish provider failure and never emit done after error", async (t) => {
  const { request } = await setup(t, modelLayer(modelFailure));
  assert.equal((await request("tutor/chat", { input: "hello", messages: [] })).status, 503);
  const stream = await request("tutor/chat/stream", { input: "hello", messages: [] });
  assert.equal(stream.status, 200);
  const body = await stream.text();
  const events = body
    .trim()
    .split("\n")
    .map((s) => JSON.parse(s));
  assert.equal(events.at(-1).type, "error");
  assert.ok(!events.some((e) => e.type === "done"));
  assert.doesNotMatch(body, /PRIVATE_PROVIDER_ERROR/);
  for (const maxSteps of [-1, 0, 1.5, 10000]) {
    for (const route of ["tutor/chat", "tutor/chat/stream"])
      assert.equal((await request(route, { input: "x", messages: [], maxSteps })).status, 400);
  }
});

test("server budget: default eight, smaller budget allowed, invalid values never call model", async () => {
  const harness = AgentHarness.make({ name: "test", skills: [], commands: [] });
  for (const maxSteps of [undefined, 2, -1, 1.5, 10000, NaN, Infinity]) {
    let calls = 0;
    const model = modelLayer(() => {
      calls++;
      return Effect.succeed(callPart("missing"));
    });
    const input = { input: "loop", ...(maxSteps === undefined ? {} : { maxSteps }) };
    await assert.rejects(
      Effect.runPromise(
        AgentSession.run(harness, input).pipe(Effect.provide(Layer.mergeAll(harness.layer, model))),
      ),
    );
    assert.equal(calls, maxSteps === undefined ? 8 : maxSteps === 2 ? 2 : 0);
  }
  assert.throws(() =>
    Schema.decodeUnknownSync(TutorChatRequest)({ messages: [], input: "x", maxSteps: 10000 }),
  );
});

test("artifact creation: neither normal HTTP nor stream leak tool JSON or model answer keys", async (t) => {
  let step = 0;
  const model = modelLayer(() =>
    Effect.succeed(
      step++ % 2 === 0
        ? callPart(`artifacts create '${JSON.stringify(quiz)}'`)
        : textPart("PRIVATE_EXPLANATION: q1=a, q2=true"),
    ),
  );
  const { request } = await setup(t, model);
  for (const route of ["tutor/chat", "tutor/chat/stream"]) {
    const response = await request(route, { messages: [], input: "Crea un quiz" });
    assert.equal(response.status, 200);
    const body = await response.text();
    assert.doesNotMatch(
      body,
      /PRIVATE_EXPLANATION|correctOptionId|correctAnswer|expectedAnswer|q1=a/,
    );
    assert.match(body, /lista lateral/);
  }
});

test("model timeout at 60s with controlled clock", async () => {
  const harness = AgentHarness.make({ name: "test", skills: [], commands: [] });
  let calls = 0;
  const model = modelLayer(() => {
    calls++;
    return Effect.never;
  });
  const program = Effect.gen(function* () {
    const fiber = yield* AgentSession.run(harness, { input: "timeout" }).pipe(Effect.forkChild);
    yield* Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)));
    yield* TestClock.adjust("61 seconds");
    return yield* Fiber.join(fiber);
  }).pipe(
    Effect.provide(
      Layer.mergeAll(harness.layer, model).pipe(Layer.provideMerge(TestClock.layer())),
    ),
  );
  await assert.rejects(Effect.runPromise(program), /Timeout/);
  assert.equal(calls, 1);
});

test("whole agent operation times out at 180s across individually valid calls", async () => {
  const harness = AgentHarness.make({ name: "test", skills: [], commands: [] });
  let calls = 0;
  const program = Effect.gen(function* () {
    const starts = yield* Effect.forEach([0, 1, 2, 3], () => Deferred.make<void>());
    const model = modelLayer(() =>
      Effect.gen(function* () {
        const index = calls++;
        yield* Deferred.succeed(starts[index]!, undefined);
        yield* Effect.sleep("50 seconds");
        return callPart("missing");
      }),
    );
    const fiber = yield* AgentSession.run(harness, { input: "global timeout" }).pipe(
      Effect.provide(Layer.mergeAll(harness.layer, model)),
      Effect.forkChild,
    );
    for (let index = 0; index < 3; index++) {
      yield* Deferred.await(starts[index]!);
      yield* TestClock.adjust("50 seconds");
    }
    yield* Deferred.await(starts[3]!);
    yield* TestClock.adjust("31 seconds");
    return yield* Fiber.join(fiber);
  }).pipe(Effect.provide(TestClock.layer()));

  await assert.rejects(Effect.runPromise(program), /Timeout/);
  assert.equal(calls, 4);
});
