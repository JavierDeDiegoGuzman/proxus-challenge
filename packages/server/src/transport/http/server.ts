import { Effect, FileSystem, Layer, Schema, Stream } from "effect";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { createServer } from "node:http";
import { HttpRouter, HttpServerRequest, HttpServerResponse, Multipart } from "effect/unstable/http";
import { HttpApiBuilder, HttpApiScalar } from "effect/unstable/httpapi";
import { LanguageModel } from "effect/unstable/ai";
import { MaterialPagesStreamEvent, ProxusApi, TutorChatRequest, TutorChatStreamEvent } from "@proxus/shared";
import { MaterialRepository } from "../../domain/materials/material.ts";
import { GeminiModel } from "../../domain/agents/gemini.ts";
import { EssayGraderServiceLive } from "../../domain/artifacts/essay-grader.ts";
import { TutorChatService, TutorChatServiceLive } from "../../domain/agents/academic-tutor/tutor-chat-service.ts";
import { FileArtifactRepository } from "../../infra/artifacts/file-artifact-repository.ts";
import { FileMaterialRepository } from "../../infra/materials/file-material-repository.ts";
import { PopplerPdfService } from "../../infra/materials/poppler-pdf-service.ts";
import { HttpHandlersLive } from "./handlers.ts";

const ApiRoutes = HttpApiBuilder.layer(ProxusApi, {
  openapiPath: "/openapi.json"
}).pipe(
  Layer.provide(HttpHandlersLive)
);

const DocsRoute = HttpApiScalar.layer(ProxusApi, {
  path: "/docs"
});

const encoder = new TextEncoder();

const encodeNdjson = (event: TutorChatStreamEvent) =>
  encoder.encode(`${JSON.stringify(Schema.encodeSync(TutorChatStreamEvent)(event))}\n`);

const TutorStreamRoute = HttpRouter.add("POST", "/api/tutor/chat/stream", () =>
  Effect.gen(function* () {
    const input = yield* HttpServerRequest.schemaBodyJson(TutorChatRequest);
    const tutor = yield* TutorChatService;
    const languageModel = yield* LanguageModel.LanguageModel;
    const body = tutor.streamMessage(input).pipe(
      Stream.provideService(LanguageModel.LanguageModel, languageModel),
      Stream.map(encodeNdjson)
    );

    return HttpServerResponse.stream(body, {
      contentType: "application/x-ndjson",
      headers: {
        "cache-control": "no-cache",
        "x-accel-buffering": "no"
      }
    });
  })
);

const encodeMaterialPagesNdjson = (event: MaterialPagesStreamEvent) =>
  encoder.encode(`${JSON.stringify(Schema.encodeSync(MaterialPagesStreamEvent)(event))}\n`);

const MaterialPagesStreamRoute = HttpRouter.add("GET", "/api/materials/:id/pages/stream", () =>
  Effect.gen(function* () {
    const { id } = yield* HttpRouter.schemaPathParams(Schema.Struct({ id: Schema.String }));
    const materials = yield* MaterialRepository;
    const material = yield* materials.get(id);
    const startEvent: MaterialPagesStreamEvent = { type: "start", material };
    const doneEvent: MaterialPagesStreamEvent = { type: "done" };
    const body = Stream.make(startEvent).pipe(
      Stream.concat(materials.streamPages(id).pipe(
        Stream.map((page): MaterialPagesStreamEvent => ({ type: "page", page }))
      )),
      Stream.concat(Stream.make(doneEvent)),
      Stream.map(encodeMaterialPagesNdjson)
    );

    return HttpServerResponse.stream(body, {
      contentType: "application/x-ndjson",
      headers: {
        "cache-control": "no-cache",
        "x-accel-buffering": "no"
      }
    });
  }).pipe(Effect.orDie)
);

const MaterialUploadRoute = HttpRouter.add("POST", "/api/materials/upload", () =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const fs = yield* FileSystem.FileSystem;
    const persisted = yield* request.multipart;

    const fileField = persisted["file"];
    const dirField = persisted["directory"];
    const dir = typeof dirField === "string" ? dirField : "";

    if (fileField === undefined || fileField === null || typeof fileField === "string") {
      return yield* Effect.die(new Error("No file provided"));
    }

    const files = Array.isArray(fileField) ? fileField : [fileField];
    if (files.length === 0 || !Multipart.isPersistedFile(files[0])) {
      return yield* Effect.die(new Error("No file provided"));
    }

    const persistedFile = files[0];
    const fileName = persistedFile.name;
    const content = yield* fs.readFile(persistedFile.path);

    const materials = yield* MaterialRepository;
    const material = yield* materials.upload(fileName, content, dir);

    return yield* HttpServerResponse.json(material, { status: 201 });
  }).pipe(Effect.orDie, Effect.scoped)
);

const MaterialDownloadRoute = HttpRouter.add("GET", "/api/materials/:id/download", () =>
  Effect.gen(function* () {
    const { id } = yield* HttpRouter.schemaPathParams(Schema.Struct({ id: Schema.String }));
    const materials = yield* MaterialRepository;
    const material = yield* materials.get(id);
    const filePath = yield* materials.getPath(id);
    return yield* HttpServerResponse.file(filePath, {
      contentType: "application/pdf",
      headers: {
        "content-disposition": `attachment; filename="${material.fileName}"`
      }
    });
  }).pipe(Effect.orDie)
);

const Routes = Layer.mergeAll(ApiRoutes, DocsRoute, TutorStreamRoute, MaterialPagesStreamRoute, MaterialUploadRoute, MaterialDownloadRoute);

const DomainLive = Layer.provideMerge(
  Layer.provideMerge(TutorChatServiceLive, EssayGraderServiceLive),
  GeminiModel
);

const InfraLive = Layer.mergeAll(
  FileMaterialRepository.layer(".data/materials/pdfs").pipe(
    Layer.provide(PopplerPdfService.layer)
  ),
  FileArtifactRepository.layer(".data/artifacts").pipe(
    Layer.provide(NodeServices.layer)
  )
);

export const HttpServerLive = HttpRouter.serve(Routes).pipe(
  Layer.provide(DomainLive),
  Layer.provide(InfraLive),
  Layer.provide(NodeHttpServer.layer(
    () => createServer(),
    { port: Number(process.env.PORT ?? "3000") }
  ))
);
