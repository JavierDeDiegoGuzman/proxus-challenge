import { Layer } from "effect";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { createServer } from "node:http";
import { HttpRouter } from "effect/unstable/http";
import { HttpApiBuilder, HttpApiScalar } from "effect/unstable/httpapi";
import { ProxusApi } from "@proxus/shared";
import { PdfAssistantServiceLive } from "../../domain/agents/pdf-assistant/pdf-assistant-service.ts";
import { FileArtifactRepository } from "../../infra/artifacts/file-artifact-repository.ts";
import { OpenRouterAgentServiceLive } from "../../infra/agents/openrouter-agent-service.ts";
import { PdfProcessorClientLive } from "../../infra/documents/pdf-processor-client.ts";
import { FileCanonicalDocumentRepository } from "../../infra/documents/file-canonical-document-repository.ts";
import { FileDocumentAnalysisRepository } from "../../infra/documents/file-document-analysis-repository.ts";
import { FileKnowledgeGraphRepository } from "../../infra/documents/file-knowledge-graph-repository.ts";
import { KnowledgeGraphJobRunnerLive } from "../../infra/documents/knowledge-graph-job-runner.ts";
import { FileMaterialRepository } from "../../infra/materials/file-material-repository.ts";
import { PopplerPdfService } from "../../infra/materials/poppler-pdf-service.ts";
import { HttpHandlersLive } from "./handlers.ts";
import { PdfAssistantRoutes } from "./pdf-assistant-routes.ts";

const ApiRoutes = HttpApiBuilder.layer(ProxusApi, {
  openapiPath: "/openapi.json"
}).pipe(
  Layer.provide(HttpHandlersLive)
);

const DocsRoute = HttpApiScalar.layer(ProxusApi, {
  path: "/docs"
});

const Routes = Layer.mergeAll(ApiRoutes, DocsRoute, PdfAssistantRoutes);

const DomainLive = PdfAssistantServiceLive.pipe(
  Layer.provide(OpenRouterAgentServiceLive)
);

const DocumentInfraLive = Layer.mergeAll(
  FileCanonicalDocumentRepository.layer(".data/documents"),
  FileDocumentAnalysisRepository.layer(".data/document-analysis"),
  FileKnowledgeGraphRepository.layer(".data/knowledge-graphs"),
  PdfProcessorClientLive
);

const InfraLive = Layer.mergeAll(
  FileMaterialRepository.layer(".data/materials/pdfs").pipe(
    Layer.provide(PopplerPdfService.layer)
  ),
  FileArtifactRepository.layer(".data/artifacts"),
  KnowledgeGraphJobRunnerLive.layer
).pipe(Layer.provideMerge(DocumentInfraLive));

export const HttpServerLive = HttpRouter.serve(Routes).pipe(
  Layer.provide(DomainLive),
  Layer.provide(InfraLive),
  Layer.provide(NodeHttpServer.layer(
    () => createServer(),
    { port: Number(process.env.TYPESCRIPT_BACKEND_PORT ?? "3000") }
  ))
);
