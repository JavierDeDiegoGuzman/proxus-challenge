import { Effect, FileSystem, Layer } from "effect";
import { HttpApiBuilder } from "effect/unstable/httpapi";
import { ProxusApi } from "@proxus/shared";
import { TutorChatService } from "../../domain/agents/academic-tutor/tutor-chat-service.ts";
import { ArtifactRepository, type Artifact } from "../../domain/artifacts/artifact.ts";
import { MaterialRepository } from "../../domain/materials/material.ts";
import { PdfProcessorClient } from "../../infra/documents/pdf-processor-client.ts";
import { CanonicalDocumentRepository } from "../../domain/documents/canonical-document-repository.ts";
import { DocumentAnalysisRepository } from "../../domain/documents/document-analysis-repository.ts";

export const TutorHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "tutor",
  Effect.fn(function* (handlers) {
    const tutor = yield* TutorChatService;

    return handlers.handle("chat", ({ payload }) =>
      tutor.sendMessage(payload).pipe(Effect.orDie)
    );
  })
);

export const MaterialsHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "materials",
  Effect.fn(function* (handlers) {
    const materials = yield* MaterialRepository;

    return handlers
      .handle("list", () => materials.list().pipe(
        Effect.map((items) => ({ materials: items })),
        Effect.orDie
      ))
      .handle("get", ({ params }) => materials.get(params.id).pipe(Effect.orDie));
  })
);

const artifactSummary = (artifact: Artifact) => ({
  id: artifact.id,
  kind: artifact.kind,
  title: artifact.title
});

export const ArtifactsHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "artifacts",
  Effect.fn(function* (handlers) {
    const artifacts = yield* ArtifactRepository;

    return handlers
      .handle("list", ({ query }) => artifacts.listArtifacts({ kind: query.kind }).pipe(
        Effect.map((items) => ({ artifacts: items.map(artifactSummary) })),
        Effect.orDie
      ))
      .handle("get", ({ params }) => artifacts.getArtifact(params.id).pipe(Effect.orDie))
      .handle("submit", ({ params, payload }) => artifacts.submitAttempt({
        ...payload,
        artifactId: params.id
      }).pipe(
        Effect.flatMap((attempt) => artifacts.gradeAttempt(attempt.id)),
        Effect.orDie
      ));
  })
);

export const DocumentsHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "documents",
  Effect.fn(function* (handlers) {
    const fileSystem = yield* FileSystem.FileSystem;
    const pdfProcessor = yield* PdfProcessorClient;
    const documents = yield* CanonicalDocumentRepository;
    const analyses = yield* DocumentAnalysisRepository;

    return handlers.handle("extract", ({ payload }) =>
      fileSystem.readFile(payload.file.path).pipe(
        Effect.mapError(() => ({
          code: "PDF_PROCESSOR_UNAVAILABLE" as const,
          message: "The PDF processing service is unavailable.",
          details: {}
        })),
        Effect.flatMap((bytes) => pdfProcessor.extract({
          bytes,
          fileName: payload.file.name,
          contentType: payload.file.contentType
        })),
        Effect.tap(({ document, analysisDocument }) => analyses.save(
          document.contentHash,
          analysisDocument
        ).pipe(
          Effect.mapError(() => ({
            code: "PDF_DOCUMENT_STORAGE_UNAVAILABLE" as const,
            message: "The extracted PDF could not be stored.",
            details: {}
          }))
        )),
        Effect.tap(({ document }) => documents.save(document).pipe(
          Effect.mapError(() => ({
            code: "PDF_DOCUMENT_STORAGE_UNAVAILABLE" as const,
            message: "The extracted PDF could not be stored.",
            details: {}
          }))
        )),
        Effect.map(({ document }) => document)
      )
    );
  })
);

export const HttpHandlersLive = Layer.mergeAll(
  TutorHttpHandlers,
  MaterialsHttpHandlers,
  ArtifactsHttpHandlers,
  DocumentsHttpHandlers
);
