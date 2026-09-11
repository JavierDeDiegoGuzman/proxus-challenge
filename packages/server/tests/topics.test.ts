import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer, Schema, Stream } from "effect";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { HttpRouter } from "effect/unstable/http";
import { LanguageModel, Response } from "effect/unstable/ai";
import { PrepareTopicInput, StudyTopic } from "@proxus/shared";
import { ArtifactRepository } from "../src/domain/artifacts/artifact.ts";
import { FileArtifactRepository } from "../src/infra/artifacts/file-artifact-repository.ts";
import { MaterialNotFound, MaterialRepository } from "../src/domain/materials/material.ts";
import { MaterialDeletionService } from "../src/domain/materials/material-deletion.ts";
import { DailyCloseService } from "../src/domain/daily-close/daily-close.ts";
import {
  TopicPreparationServiceLive,
  TopicRepository,
  type PreparedTopicRequest,
} from "../src/domain/topics/topic.ts";
import { TutorChatServiceLive } from "../src/domain/agents/academic-tutor/tutor-chat-service.ts";
import { FileTopicRepository } from "../src/infra/topics/file-topic-repository.ts";
import { ApiRoutes } from "../src/transport/http/server.ts";
import { unusedPracticeServiceLayer } from "./practice-fixture.ts";
import { ExplainService } from "../src/domain/explain/explain.ts";
import { FinalExamService } from "../src/domain/final-exam/final-exam.ts";
import { TranscriptionService } from "../src/domain/explain/transcription.ts";

const material = {
  id: "source-pdf",
  title: "Synthetic source",
  fileName: "source-pdf.pdf",
  pageCount: 3,
  uploadedAt: "2026-09-07T00:00:00.000Z",
} as const;

const materialLayer = Layer.succeed(MaterialRepository)({
  list: () => Effect.succeed([material]),
  get: (id) =>
    id === material.id
      ? Effect.succeed(material)
      : Effect.fail(new MaterialNotFound({ materialId: id })),
  remove: (id) =>
    id === material.id
      ? Effect.succeed(material)
      : Effect.fail(new MaterialNotFound({ materialId: id })),
  renderPages: (id) => Effect.fail(new MaterialNotFound({ materialId: id })),
});

const modelLayer = Layer.effect(LanguageModel.LanguageModel)(
  LanguageModel.make({
    generateText: () => Effect.succeed([Response.makePart("text", { text: "unused" })]),
    streamText: () => Stream.empty,
  }),
);

const preparedRequest = (overrides: Partial<PreparedTopicRequest> = {}): PreparedTopicRequest => ({
  requestId: "request-1",
  title: "Topic one",
  source: {
    materialId: material.id,
    title: material.title,
    fileName: material.fileName,
    uploadedAt: material.uploadedAt,
    pages: [1, 2, 3],
  },
  now: "2026-09-07T10:00:00.000Z",
  ...overrides,
});

test("topic contract rejects blank fields, empty pages, duplicates and non-positive pages", () => {
  const valid = {
    requestId: "request-1",
    title: "Topic",
    materialId: material.id,
    pages: [1, 2],
  } as const;
  Schema.decodeUnknownSync(PrepareTopicInput)(valid);
  for (const invalid of [
    { ...valid, requestId: "   " },
    { ...valid, title: "" },
    { ...valid, materialId: " " },
    { ...valid, pages: [] },
    { ...valid, pages: [1, 1] },
    { ...valid, pages: [0] },
    { ...valid, pages: [1.5] },
  ])
    assert.throws(() => Schema.decodeUnknownSync(PrepareTopicInput)(invalid));
});

test("file repository writes a versioned topic atomically and recovers it after restart", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-topics-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const first = await Effect.runPromise(
    FileTopicRepository.make(directory).pipe(Effect.provide(NodeServices.layer)),
  );
  const created = await Effect.runPromise(first.prepare(preparedRequest()));
  assert.equal(created.created, true);

  const files = await readdir(directory);
  assert.deepEqual(files, [`${encodeURIComponent(created.topic.id)}.json`]);
  const stored = JSON.parse(await readFile(join(directory, files[0]!), "utf8"));
  assert.equal(stored.storageVersion, 1);
  assert.equal(stored.topic.schemaVersion, 1);
  assert.equal(stored.topic.revision, 1);

  const restarted = await Effect.runPromise(
    FileTopicRepository.make(directory).pipe(Effect.provide(NodeServices.layer)),
  );
  assert.deepEqual(await Effect.runPromise(restarted.get(created.topic.id)), created.topic);
  const repeated = await Effect.runPromise(
    restarted.prepare(preparedRequest({ now: "2026-09-08T10:00:00.000Z" })),
  );
  assert.equal(repeated.created, false);
  assert.equal(repeated.topic.id, created.topic.id);
  assert.equal((await readdir(directory)).length, 1);
});

test("concurrent retries create one topic and reusing the request id with other data conflicts", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-topics-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const repo = await Effect.runPromise(
    FileTopicRepository.make(directory).pipe(Effect.provide(NodeServices.layer)),
  );
  const results = await Effect.runPromise(
    Effect.all([repo.prepare(preparedRequest()), repo.prepare(preparedRequest())], {
      concurrency: "unbounded",
    }),
  );
  assert.deepEqual(results.map((result) => result.created).sort(), [false, true]);
  assert.equal(results[0].topic.id, results[1].topic.id);
  await assert.rejects(
    Effect.runPromise(repo.prepare(preparedRequest({ title: "Different topic" }))),
  );
  assert.equal((await readdir(directory)).filter((file) => file.endsWith(".json")).length, 1);
});

test("unknown storage versions fail explicitly instead of being silently interpreted", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-topics-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, "future.json"), JSON.stringify({ storageVersion: 2, topic: {} }));
  const repo = await Effect.runPromise(
    FileTopicRepository.make(directory).pipe(Effect.provide(NodeServices.layer)),
  );
  await assert.rejects(Effect.runPromise(repo.get("future")), /TopicRepositorySerializationError/);
});

test("topics HTTP prepares from an existing material, validates pages and preserves artifacts", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-topics-http-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const artifactDirectory = join(directory, "artifacts");
  const topicDirectory = join(directory, "topics");
  const artifacts = await Effect.runPromise(
    FileArtifactRepository.make(artifactDirectory).pipe(Effect.provide(NodeServices.layer)),
  );
  const existingArtifact = await Effect.runPromise(
    artifacts.createArtifact({ kind: "note", title: "Existing note", markdown: "Keep me" }),
  );
  const artifactFile = join(
    artifactDirectory,
    "artifacts",
    `${encodeURIComponent(existingArtifact.id)}.json`,
  );
  const originalArtifact = await readFile(artifactFile, "utf8");
  const topics = await Effect.runPromise(
    FileTopicRepository.make(topicDirectory).pipe(Effect.provide(NodeServices.layer)),
  );
  const repositories = Layer.mergeAll(
    materialLayer,
    Layer.succeed(ArtifactRepository)(artifacts),
    Layer.succeed(TopicRepository)(topics),
  );
  const services = Layer.mergeAll(
    repositories,
    modelLayer,
    TutorChatServiceLive.pipe(Layer.provide(repositories)),
    TopicPreparationServiceLive.pipe(Layer.provide(repositories)),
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
    ApiRoutes.pipe(Layer.provide(services), Layer.provide(NodeHttpServer.layerHttpServices)),
    { disableLogger: true },
  );
  t.after(() => app.dispose());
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

  const prepared = await request("topics/prepare", {
    requestId: "http-request",
    title: "HTTP topic",
    materialId: material.id,
    pages: [3, 1, 2],
  });
  assert.equal(prepared.status, 200);
  const body = await prepared.json();
  Schema.decodeUnknownSync(StudyTopic)(body.topic);
  assert.equal(body.created, true);
  assert.deepEqual(body.topic.sources[0].pages, [1, 2, 3]);
  assert.equal((await request(`topics/${body.topic.id}`)).status, 200);
  assert.equal((await request("topics/missing")).status, 404);
  const list = await (await request("topics/")).json();
  assert.equal(list.topics.length, 1);
  assert.equal(list.topics[0].sourceCount, 1);
  assert.equal(
    (
      await request("topics/prepare", {
        requestId: "bad-pages",
        title: "Bad",
        materialId: material.id,
        pages: [4],
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request("topics/prepare", {
        requestId: "missing-material",
        title: "Bad",
        materialId: "missing",
        pages: [1],
      })
    ).status,
    404,
  );
  assert.equal(await readFile(artifactFile, "utf8"), originalArtifact);
  assert.deepEqual(
    await Effect.runPromise(artifacts.getArtifact(existingArtifact.id)),
    existingArtifact,
  );
});
