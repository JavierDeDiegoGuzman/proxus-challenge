import { Effect, FileSystem, Layer } from "effect";
import { HttpApiBuilder } from "effect/unstable/httpapi";
import {
  ProxusApi,
  type CanonicalDocument,
  type PdfDocumentStorageUnavailableError
} from "@proxus/shared";
import { TutorChatService } from "../../domain/agents/academic-tutor/tutor-chat-service.ts";
import { ArtifactRepository, type Artifact } from "../../domain/artifacts/artifact.ts";
import { MaterialRepository } from "../../domain/materials/material.ts";
import {
  PdfProcessorClient,
  type PdfProcessorExtraction
} from "../../infra/documents/pdf-processor-client.ts";
import {
  CanonicalDocumentRepository,
  type CanonicalDocumentRepository as CanonicalDocumentRepositoryType
} from "../../domain/documents/canonical-document-repository.ts";
import {
  DocumentAnalysisRepository,
  type DocumentAnalysisRepository as DocumentAnalysisRepositoryType
} from "../../domain/documents/document-analysis-repository.ts";
import {
  KnowledgeGraphJobRunner,
  type KnowledgeGraphJobRunner as KnowledgeGraphJobRunnerType
} from "../../infra/documents/knowledge-graph-job-runner.ts";

interface DocumentStorageWorkflowDependencies {
  readonly documents: CanonicalDocumentRepositoryType;
  readonly analyses: DocumentAnalysisRepositoryType;
  readonly graphJobs: Pick<KnowledgeGraphJobRunnerType, "enqueue">;
}

/** Maps artifact persistence failures to the stable browser-facing document storage error. */
function documentStorageUnavailable(): PdfDocumentStorageUnavailableError {
  return {
    code: "PDF_DOCUMENT_STORAGE_UNAVAILABLE",
    message: "The extracted PDF could not be stored.",
    details: {}
  };
}

/** Persists both PDF artifacts before scheduling graph work and returning the canonical document. */
export function persistDocumentExtraction(
  extraction: PdfProcessorExtraction,
  dependencies: DocumentStorageWorkflowDependencies
): Effect.Effect<CanonicalDocument, PdfDocumentStorageUnavailableError> {
  return Effect.gen(function* () {
    yield* dependencies.analyses.save(
      extraction.document.contentHash,
      extraction.analysisDocument
    ).pipe(Effect.mapError(documentStorageUnavailable));
    yield* dependencies.documents.save(extraction.document).pipe(
      Effect.mapError(documentStorageUnavailable)
    );
    yield* dependencies.graphJobs.enqueue(extraction.document.contentHash);
    return extraction.document;
  });
}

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
    const graphJobs = yield* KnowledgeGraphJobRunner;

    return handlers
      .handle("extract", ({ payload }) =>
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
          Effect.flatMap((extraction) => persistDocumentExtraction(extraction, {
            documents,
            analyses,
            graphJobs
          }))
        )
      )
      .handle("getKnowledgeGraph", ({ params }) => graphJobs.getStatus(params.contentHash))
      .handle("retryKnowledgeGraph", ({ params }) => graphJobs.retry(params.contentHash));
  })
);

export const HttpHandlersLive = Layer.mergeAll(
  TutorHttpHandlers,
  MaterialsHttpHandlers,
  ArtifactsHttpHandlers,
  DocumentsHttpHandlers
);
