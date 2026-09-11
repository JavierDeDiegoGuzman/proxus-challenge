// Offline UI fixture: real HTTP handlers/repository, synthetic data and failing model.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { Effect, Layer, Stream } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { HttpRouter } from "effect/unstable/http";
import { AiError, LanguageModel } from "effect/unstable/ai";
import { ArtifactRepository } from "../src/domain/artifacts/artifact.ts";
import { FileArtifactRepository } from "../src/infra/artifacts/file-artifact-repository.ts";
import { MaterialRepository, MaterialNotFound } from "../src/domain/materials/material.ts";
import { TutorChatServiceLive } from "../src/domain/agents/academic-tutor/tutor-chat-service.ts";
import { ApiRoutes, TutorStreamRoute } from "../src/transport/http/server.ts";
import { TopicPreparationServiceLive, TopicRepository } from "../src/domain/topics/topic.ts";
import { FileTopicRepository } from "../src/infra/topics/file-topic-repository.ts";
import {
  PracticeQuestionGenerator,
  PracticeRepository,
  PracticeServiceLive,
} from "../src/domain/practice/practice.ts";
import { FilePracticeRepository } from "../src/infra/practice/file-practice-repository.ts";
import { StudyService } from "../src/domain/study/study.ts";
import { RecallService } from "../src/domain/recall/recall.ts";
import { ExplainService } from "../src/domain/explain/explain.ts";
import { FinalExamService } from "../src/domain/final-exam/final-exam.ts";
import { TranscriptionService } from "../src/domain/explain/transcription.ts";

const directory = await mkdtemp(join(tmpdir(), "proxus-manual-"));
const repo = await Effect.runPromise(
  FileArtifactRepository.make(directory).pipe(Effect.provide(NodeServices.layer)),
);
const topicRepo = await Effect.runPromise(
  FileTopicRepository.make(join(directory, "topics")).pipe(Effect.provide(NodeServices.layer)),
);
const practiceRepo = await Effect.runPromise(
  FilePracticeRepository.make(join(directory, "practice")).pipe(Effect.provide(NodeServices.layer)),
);
await Effect.runPromise(
  repo.createArtifact({
    kind: "quiz",
    title: "Prueba técnica: dos preguntas",
    questions: [
      {
        type: "multiple-choice",
        id: "q1",
        prompt: "¿Cuánto es 2 + 2?",
        options: [
          { id: "a", text: "4" },
          { id: "b", text: "5" },
        ],
        correctOptionId: "a",
        explanation: "Dos más dos son cuatro.",
      },
      {
        type: "true-false",
        id: "q2",
        prompt: "La Tierra es plana.",
        correctAnswer: false,
        explanation: "La Tierra tiene forma aproximadamente esférica.",
      },
    ],
  }),
);
const fixtureMaterial = {
  id: "material-demo",
  title: "Material sintético",
  fileName: "material-demo.pdf",
  pageCount: 3,
  uploadedAt: "2026-09-07T00:00:00.000Z",
} as const;
const repositories = Layer.mergeAll(
  Layer.succeed(ArtifactRepository)(repo),
  Layer.succeed(TopicRepository)(topicRepo),
  Layer.succeed(PracticeRepository)(practiceRepo),
  Layer.succeed(MaterialRepository)({
    list: () => Effect.succeed([fixtureMaterial]),
    get: (id) =>
      id === fixtureMaterial.id
        ? Effect.succeed(fixtureMaterial)
        : Effect.fail(new MaterialNotFound({ materialId: id })),
    renderPages: (id) => Effect.fail(new MaterialNotFound({ materialId: id })),
  }),
);
const generator = Layer.succeed(PracticeQuestionGenerator)({
  generate: (_topic, count) =>
    Effect.succeed(
      Array.from({ length: count }, (_, index) => ({
        objective: `Objetivo sintético ${index + 1}`,
        prompt: `¿Qué opción demuestra el concepto sintético ${index + 1}?`,
        options: [
          { id: "a", text: "La explicación correcta" },
          { id: "b", text: "Un distractor incorrecto" },
          { id: "c", text: "Otro distractor" },
        ],
        correctOptionId: "a",
        explanation: "La primera opción coincide con la fuente sintética.",
        pages: [(index % 3) + 1],
      })),
    ),
});
const practice = PracticeServiceLive.pipe(Layer.provide(Layer.mergeAll(repositories, generator)));
const model = Layer.effect(LanguageModel.LanguageModel)(
  LanguageModel.make({
    generateText: () =>
      Effect.fail(
        AiError.make({
          module: "fixture",
          method: "generateText",
          reason: new AiError.UnknownError({ description: "Fallo simulado" }),
        }),
      ),
    streamText: () => Stream.empty,
  }),
);
const server = HttpRouter.serve(Layer.mergeAll(ApiRoutes, TutorStreamRoute)).pipe(
  Layer.provide(
    Layer.mergeAll(
      TutorChatServiceLive.pipe(Layer.provide(repositories)),
      TopicPreparationServiceLive.pipe(Layer.provide(repositories)),
      model,
      repositories,
      practice,
      Layer.succeed(StudyService)({
        get: () => Effect.die("Study is not included in the offline fixture"),
        generate: () => Effect.die("Study is not included in the offline fixture"),
        submit: () => Effect.die("Study is not included in the offline fixture"),
      }),
      Layer.succeed(RecallService)({
        get: () => Effect.die("Recall is not included in the offline fixture"),
        submit: () => Effect.die("Recall is not included in the offline fixture"),
      }),
      Layer.succeed(ExplainService)({
        get: () => Effect.die("Explain is not included in the offline fixture"),
        start: () => Effect.die("Explain is not included in the offline fixture"),
        send: () => Effect.die("Explain is not included in the offline fixture"),
        finish: () => Effect.die("Explain is not included in the offline fixture"),
      }),
      Layer.succeed(TranscriptionService)({
        transcribe: () => Effect.die("Transcription is not included in the offline fixture"),
      }),
      Layer.succeed(FinalExamService)({
        preview: () => Effect.die("Final exam is not included in the offline fixture"),
        create: () => Effect.die("Final exam is not included in the offline fixture"),
        get: () => Effect.die("Final exam is not included in the offline fixture"),
        answer: () => Effect.die("Final exam is not included in the offline fixture"),
        finish: () => Effect.die("Final exam is not included in the offline fixture"),
      }),
    ),
  ),
  Layer.provide(NodeHttpServer.layer(() => createServer(), { host: "127.0.0.1", port: 3101 })),
  Layer.provide(NodeServices.layer),
);
const controller = new AbortController();
process.once("SIGINT", () => controller.abort());
process.once("SIGTERM", () => controller.abort());
console.log("Fixture API http://127.0.0.1:3101 — sin Gemini ni datos reales");
try {
  await Effect.runPromise(Layer.launch(server), { signal: controller.signal });
} catch (error) {
  if (!controller.signal.aborted) throw error;
} finally {
  await rm(directory, { recursive: true, force: true });
}
