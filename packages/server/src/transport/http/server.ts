import { Effect, Layer, Schema, Stream } from "effect";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { createServer } from "node:http";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/unstable/http";
import { HttpApiBuilder, HttpApiScalar } from "effect/unstable/httpapi";
import { LanguageModel } from "effect/unstable/ai";
import { ProxusApi, TutorChatRequest, TutorChatStreamEvent } from "@proxus/shared";
import { GeminiModel } from "../../domain/agents/gemini.ts";
import {
  TutorChatService,
  TutorChatServiceLive,
} from "../../domain/agents/academic-tutor/tutor-chat-service.ts";
import { FileArtifactRepository } from "../../infra/artifacts/file-artifact-repository.ts";
import { FileMaterialRepository } from "../../infra/materials/file-material-repository.ts";
import { PopplerPdfService } from "../../infra/materials/poppler-pdf-service.ts";
import { TopicPreparationServiceLive } from "../../domain/topics/topic.ts";
import { FileTopicRepository } from "../../infra/topics/file-topic-repository.ts";
import {
  PracticeQuestionGeneratorLive,
  PracticeServiceLive,
} from "../../domain/practice/practice.ts";
import { FilePracticeRepository } from "../../infra/practice/file-practice-repository.ts";
import { StudyGeneratorLive, StudyServiceLive } from "../../domain/study/study.ts";
import { FileStudyRepository } from "../../infra/study/file-study-repository.ts";
import { RecallEvaluatorLive, RecallServiceLive } from "../../domain/recall/recall.ts";
import { FileRecallRepository } from "../../infra/recall/file-recall-repository.ts";
import {
  ExplainEvaluatorLive,
  ExplainInterlocutorLive,
  ExplainServiceLive,
} from "../../domain/explain/explain.ts";
import { FileExplainRepository } from "../../infra/explain/file-explain-repository.ts";
import { DailyCloseServiceLive } from "../../domain/daily-close/daily-close.ts";
import { FileDailyCloseRepository } from "../../infra/daily-close/file-daily-close-repository.ts";
import { MaterialUploadService } from "../../domain/materials/upload.ts";
import { FileMaterialUploadService } from "../../infra/materials/file-material-upload-service.ts";
import { FileMaterialDeletionService } from "../../infra/materials/file-material-deletion-service.ts";
import { FinalExamServiceLive } from "../../domain/final-exam/final-exam.ts";
import { FileFinalExamRepository } from "../../infra/final-exam/file-final-exam-repository.ts";
import { GeminiTranscriptionLive } from "../../domain/explain/transcription.ts";
import { HttpHandlersLive } from "./handlers.ts";

export const ApiRoutes = HttpApiBuilder.layer(ProxusApi, {
  openapiPath: "/openapi.json",
}).pipe(Layer.provide(HttpHandlersLive));

const DocsRoute = HttpApiScalar.layer(ProxusApi, {
  path: "/docs",
});

const encoder = new TextEncoder();

const encodeNdjson = (event: TutorChatStreamEvent) =>
  encoder.encode(`${JSON.stringify(Schema.encodeSync(TutorChatStreamEvent)(event))}\n`);

export const TutorStreamRoute = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const tutor = yield* TutorChatService;
    const languageModel = yield* LanguageModel.LanguageModel;
    yield* router.add("POST", "/api/tutor/chat/stream", () =>
      Effect.gen(function* () {
        const input = yield* HttpServerRequest.schemaBodyJson(TutorChatRequest);
        const body = tutor
          .streamMessage(input)
          .pipe(
            Stream.provideService(LanguageModel.LanguageModel, languageModel),
            Stream.map(encodeNdjson),
          );

        return HttpServerResponse.stream(body, {
          contentType: "application/x-ndjson",
          headers: {
            "cache-control": "no-cache",
            "x-accel-buffering": "no",
          },
        });
      }).pipe(
        Effect.catch(() =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe(
              {
                _tag: "InvalidRequestError",
                message: "Petición inválida: revisa el mensaje y el límite de pasos (1–8).",
              },
              { status: 400 },
            ),
          ),
        ),
      ),
    );
  }),
);

export const MaterialUploadRoute = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const uploader = yield* MaterialUploadService;
    const handleUpload = () =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const body = yield* request.multipart;
        const files = body.file;
        const requestId = body.requestId;
        const file = Array.isArray(files) ? files[0] : undefined;
        const id = typeof requestId === "string" ? requestId : undefined;
        if (file === undefined || id === undefined)
          return HttpServerResponse.jsonUnsafe(
            { message: "Envía un PDF y su identificador de reintento." },
            { status: 400 },
          );
        const result = yield* uploader.upload({
          requestId: id,
          fileName: file.name,
          temporaryPath: file.path,
        });
        return HttpServerResponse.jsonUnsafe({
          limitBytes: 15 * 1024 * 1024,
          uploads: [result],
        });
      }).pipe(
        Effect.catch((error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe(
              {
                message:
                  error._tag === "InvalidMaterialUpload" || error._tag === "MaterialUploadConflict"
                    ? error.message
                    : "No se ha podido guardar el PDF. Puedes reintentar sin volver a elegirlo.",
              },
              {
                status:
                  error._tag === "InvalidMaterialUpload" || error._tag === "MaterialUploadConflict"
                    ? 400
                    : 503,
              },
            ),
          ),
        ),
      );
    yield* router.add("POST", "/api/materials/upload", handleUpload);
  }),
);

const Routes = Layer.mergeAll(ApiRoutes, DocsRoute, TutorStreamRoute, MaterialUploadRoute);

const PracticeGeneratorLive = PracticeQuestionGeneratorLive.pipe(Layer.provide(GeminiModel));
const PracticeDomainLive = PracticeServiceLive.pipe(Layer.provide(PracticeGeneratorLive));
const StudyDomainLive = StudyServiceLive.pipe(
  Layer.provide(StudyGeneratorLive.pipe(Layer.provide(GeminiModel))),
);
const RecallDomainLive = RecallServiceLive.pipe(
  Layer.provide(RecallEvaluatorLive.pipe(Layer.provide(GeminiModel))),
);
const ExplainDomainLive = ExplainServiceLive.pipe(
  Layer.provide(ExplainInterlocutorLive.pipe(Layer.provide(GeminiModel))),
  Layer.provide(ExplainEvaluatorLive.pipe(Layer.provide(GeminiModel))),
  Layer.provide(StudyGeneratorLive.pipe(Layer.provide(GeminiModel))),
);
const MaterialUploadLive = FileMaterialUploadService.layer(
  ".data/materials/pdfs",
  ".data/material-uploads",
).pipe(Layer.provide(TopicPreparationServiceLive));

const DomainLive = Layer.mergeAll(
  TutorChatServiceLive,
  GeminiModel,
  TopicPreparationServiceLive,
  PracticeDomainLive,
  StudyDomainLive,
  RecallDomainLive,
  ExplainDomainLive,
  GeminiTranscriptionLive,
  DailyCloseServiceLive,
  FinalExamServiceLive,
  MaterialUploadLive,
  FileMaterialDeletionService.layer({
    study: ".data/study",
    recall: ".data/recall",
    practice: ".data/practice",
    explain: ".data/explain",
    dailyClose: ".data/daily-close",
    uploads: ".data/material-uploads",
  }),
);

const InfraLive = Layer.mergeAll(
  FileMaterialRepository.layer(".data/materials/pdfs").pipe(Layer.provide(PopplerPdfService.layer)),
  FileArtifactRepository.layer(".data/artifacts"),
  FileTopicRepository.layer(".data/topics"),
  FilePracticeRepository.layer(".data/practice"),
  FileFinalExamRepository.layer(".data/final-exams"),
  FileStudyRepository.layer(".data/study"),
  FileRecallRepository.layer(".data/recall"),
  FileExplainRepository.layer(".data/explain"),
  FileDailyCloseRepository.layer(".data/daily-close", ".data"),
).pipe(Layer.provideMerge(NodeServices.layer));

export const HttpServerLive = HttpRouter.serve(Routes).pipe(
  Layer.provide(DomainLive),
  Layer.provide(InfraLive),
  Layer.provide(
    NodeHttpServer.layer(() => createServer(), {
      port: Number(process.env.PORT ?? "3000"),
    }),
  ),
);
