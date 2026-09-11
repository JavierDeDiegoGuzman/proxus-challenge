import { Effect, Layer } from "effect";
import { HttpApiBuilder } from "effect/unstable/httpapi";
import { LanguageModel } from "effect/unstable/ai";
import { ProxusApi, toPublicArtifact, toApiError } from "@proxus/shared";
import { TutorChatService } from "../../domain/agents/academic-tutor/tutor-chat-service.ts";
import { ArtifactRepository, type Artifact } from "../../domain/artifacts/artifact.ts";
import { MaterialRepository } from "../../domain/materials/material.ts";
import { MaterialDeletionService } from "../../domain/materials/material-deletion.ts";
import { TopicPreparationService, TopicRepository } from "../../domain/topics/topic.ts";
import { PracticeService } from "../../domain/practice/practice.ts";
import { openGenerate, openGet, openSubmit } from "../../domain/practice/open-practice.ts";
import { StudyService } from "../../domain/study/study.ts";
import { RecallService } from "../../domain/recall/recall.ts";
import { ExplainService } from "../../domain/explain/explain.ts";
import { DailyCloseService } from "../../domain/daily-close/daily-close.ts";
import { FinalExamService } from "../../domain/final-exam/final-exam.ts";
import { TranscriptionService } from "../../domain/explain/transcription.ts";

export const TutorHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "tutor",
  Effect.fn(function* (handlers) {
    const tutor = yield* TutorChatService;
    const model = yield* LanguageModel.LanguageModel;

    return handlers.handle("chat", ({ payload }) =>
      tutor
        .sendMessage(payload)
        .pipe(
          Effect.provideService(LanguageModel.LanguageModel, model),
          Effect.mapError(toApiError),
        ),
    );
  }),
);

export const MaterialsHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "materials",
  Effect.fn(function* (handlers) {
    const materials = yield* MaterialRepository;
    const deletion = yield* MaterialDeletionService;

    return handlers
      .handle("list", () =>
        materials.list().pipe(
          Effect.map((items) => ({ materials: items })),
          Effect.mapError(toApiError),
        ),
      )
      .handle("get", ({ params }) => materials.get(params.id).pipe(Effect.mapError(toApiError)))
      .handle("remove", ({ params, payload }) =>
        deletion.remove(params.id).pipe(Effect.mapError(toApiError)),
      );
  }),
);

const artifactSummary = (artifact: Artifact) => ({
  id: artifact.id,
  kind: artifact.kind,
  title: artifact.title,
});

export const ArtifactsHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "artifacts",
  Effect.fn(function* (handlers) {
    const artifacts = yield* ArtifactRepository;

    return handlers
      .handle("list", ({ query }) =>
        artifacts.listArtifacts({ kind: query.kind }).pipe(
          Effect.map((items) => ({ artifacts: items.map(artifactSummary) })),
          Effect.mapError(toApiError),
        ),
      )
      .handle("get", ({ params }) =>
        artifacts
          .getArtifact(params.id)
          .pipe(Effect.map(toPublicArtifact), Effect.mapError(toApiError)),
      )
      .handle("submit", ({ params, payload }) =>
        artifacts
          .submitAttempt({
            ...payload,
            artifactId: params.id,
          })
          .pipe(
            Effect.flatMap((attempt) => artifacts.gradeAttempt(attempt.id)),
            Effect.mapError(toApiError),
          ),
      );
  }),
);

export const TopicsHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "topics",
  Effect.fn(function* (handlers) {
    const topics = yield* TopicRepository;
    const preparation = yield* TopicPreparationService;

    return handlers
      .handle("list", () =>
        topics.list().pipe(
          Effect.map((items) => ({
            topics: items.map((topic) => ({
              id: topic.id,
              title: topic.title,
              sourceCount: topic.sources.length,
              createdAt: topic.createdAt,
              updatedAt: topic.updatedAt,
            })),
          })),
          Effect.mapError(toApiError),
        ),
      )
      .handle("get", ({ params }) => topics.get(params.id).pipe(Effect.mapError(toApiError)))
      .handle("prepare", ({ payload }) =>
        preparation.prepare(payload).pipe(Effect.mapError(toApiError)),
      );
  }),
);

export const PracticeHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "practice",
  Effect.fn(function* (handlers) {
    const practice = yield* PracticeService;
    const model = yield* LanguageModel.LanguageModel;
    return handlers
      .handle("get", ({ params }) => practice.get(params.topicId).pipe(Effect.mapError(toApiError)))
      .handle("generate", ({ params, payload }) =>
        practice.generate(params.topicId, payload).pipe(Effect.mapError(toApiError)),
      )
      .handle("submit", ({ params, payload }) =>
        practice.submit(params.topicId, payload).pipe(Effect.mapError(toApiError)),
      )
      .handle("batchGet", ({ params }) =>
        practice.batch(params.topicId).pipe(Effect.mapError(toApiError)),
      )
      .handle("batchStart", ({ params, payload }) =>
        practice.startBatch(params.topicId, payload).pipe(Effect.mapError(toApiError)),
      )
      .handle("batchAnswer", ({ params, payload }) =>
        practice.answerBatch(params.topicId, payload).pipe(Effect.mapError(toApiError)),
      )
      .handle("openGet", ({ params }) => openGet(params.topicId).pipe(Effect.mapError(toApiError)))
      .handle("openGenerate", ({ params, payload }) =>
        openGenerate(params.topicId, payload).pipe(
          Effect.provideService(LanguageModel.LanguageModel, model),
          Effect.mapError(toApiError),
        ),
      )
      .handle("openSubmit", ({ params, payload }) =>
        openSubmit(params.topicId, payload).pipe(
          Effect.provideService(LanguageModel.LanguageModel, model),
          Effect.mapError(toApiError),
        ),
      );
  }),
);
export const FinalExamHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "finalExam",
  Effect.fn(function* (handlers) {
    const exam = yield* FinalExamService;
    return handlers
      .handle("preview", () => exam.preview().pipe(Effect.mapError(toApiError)))
      .handle("create", ({ payload }) => exam.create(payload).pipe(Effect.mapError(toApiError)))
      .handle("get", ({ params }) => exam.get(params.id).pipe(Effect.mapError(toApiError)))
      .handle("answer", ({ params, payload }) =>
        exam.answer(params.id, payload).pipe(Effect.mapError(toApiError)),
      )
      .handle("finish", ({ params, payload }) =>
        exam.finish(params.id, payload).pipe(Effect.mapError(toApiError)),
      );
  }),
);

export const StudyHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "study",
  Effect.fn(function* (handlers) {
    const study = yield* StudyService;
    return handlers
      .handle("get", ({ params }) => study.get(params.topicId).pipe(Effect.mapError(toApiError)))
      .handle("generate", ({ params, payload }) =>
        study.generate(params.topicId, payload).pipe(Effect.mapError(toApiError)),
      )
      .handle("submit", ({ params, payload }) =>
        study.submit(params.topicId, payload).pipe(Effect.mapError(toApiError)),
      );
  }),
);
export const RecallHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "recall",
  Effect.fn(function* (handlers) {
    const recall = yield* RecallService;
    return handlers
      .handle("get", ({ params }) => recall.get(params.topicId).pipe(Effect.mapError(toApiError)))
      .handle("submit", ({ params, payload }) =>
        recall.submit(params.topicId, payload).pipe(Effect.mapError(toApiError)),
      );
  }),
);
export const ExplainHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "explain",
  Effect.fn(function* (handlers) {
    const explain = yield* ExplainService;
    return handlers
      .handle("get", ({ params }) => explain.get(params.topicId).pipe(Effect.mapError(toApiError)))
      .handle("start", ({ params, payload }) =>
        explain.start(params.topicId, payload).pipe(Effect.mapError(toApiError)),
      )
      .handle("send", ({ params, payload }) =>
        explain.send(params.topicId, params.sessionId, payload).pipe(Effect.mapError(toApiError)),
      )
      .handle("finish", ({ params, payload }) =>
        explain.finish(params.topicId, params.sessionId, payload).pipe(Effect.mapError(toApiError)),
      );
  }),
);
export const TranscriptionHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "transcription",
  Effect.fn(function* (handlers) {
    const transcription = yield* TranscriptionService;
    return handlers.handle("transcribe", ({ payload }) =>
      transcription.transcribe(payload).pipe(Effect.mapError(toApiError)),
    );
  }),
);
export const DailyCloseHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "daily-close",
  Effect.fn(function* (handlers) {
    const close = yield* DailyCloseService;
    return handlers
      .handle("get", ({ params }) => close.get(params.topicId).pipe(Effect.mapError(toApiError)))
      .handle("save", ({ params, payload }) =>
        close.save(params.topicId, payload).pipe(Effect.mapError(toApiError)),
      )
      .handle("pending", () => close.pending().pipe(Effect.mapError(toApiError)))
      .handle("resume", ({ params, payload }) =>
        close.resume(params.topicId, params.closeId, payload).pipe(Effect.mapError(toApiError)),
      )
      .handle("dismiss", ({ params, payload }) =>
        close.dismiss(params.topicId, params.closeId, payload).pipe(Effect.mapError(toApiError)),
      );
  }),
);

export const HttpHandlersLive = TutorHttpHandlers.pipe(
  Layer.merge(MaterialsHttpHandlers),
  Layer.merge(ArtifactsHttpHandlers),
  Layer.merge(TopicsHttpHandlers),
  Layer.merge(PracticeHttpHandlers),
  Layer.merge(StudyHttpHandlers),
  Layer.merge(RecallHttpHandlers),
  Layer.merge(ExplainHttpHandlers),
  Layer.merge(TranscriptionHttpHandlers),
  Layer.merge(DailyCloseHttpHandlers),
  Layer.merge(FinalExamHttpHandlers),
);
