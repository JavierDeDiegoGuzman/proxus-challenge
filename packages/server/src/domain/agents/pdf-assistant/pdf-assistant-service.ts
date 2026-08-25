import type {
  PdfAssistantStreamEvent,
  PdfChatRequest,
  PdfTaskRequest
} from "@proxus/shared";
import { Context, Effect, Layer, Stream } from "effect";
import {
  AgentService,
  type AgentRequest,
  type AgentService as AgentServiceType
} from "../agent-service.ts";
import {
  CanonicalDocumentRepository,
  type CanonicalDocumentRepository as CanonicalDocumentRepositoryType,
  type CanonicalDocumentRepositoryError
} from "../../documents/canonical-document-repository.ts";
import {
  KnowledgeGraphRepository,
  type KnowledgeGraphRepository as KnowledgeGraphRepositoryType
} from "../../documents/knowledge-graph-repository.ts";
import {
  InvalidPdfSelection,
  resolvePdfSelection
} from "./pdf-context.ts";
import {
  PdfPromptRenderError,
  chatSkill,
  expandSkill,
  simplifySkill,
  summarizeSkill
} from "./pdf-skills.ts";

export type PdfAssistantPreparationError =
  | CanonicalDocumentRepositoryError
  | InvalidPdfSelection
  | PdfPromptRenderError;

export interface PdfAssistantService {
  readonly streamTask: (
    request: PdfTaskRequest
  ) => Effect.Effect<Stream.Stream<PdfAssistantStreamEvent>, PdfAssistantPreparationError>;
  readonly streamChat: (
    request: PdfChatRequest
  ) => Effect.Effect<Stream.Stream<PdfAssistantStreamEvent>, PdfAssistantPreparationError>;
}

export const PdfAssistantService = Context.Service<PdfAssistantService>(
  "@proxus/server/agents/PdfAssistantService"
);

/** Converts provider-neutral assistant snapshots into the public streaming event contract. */
function streamAgentOutput(
  agent: AgentServiceType,
  request: AgentRequest
): Stream.Stream<PdfAssistantStreamEvent> {
  const output = agent.stream(request).pipe(
    Stream.filter((message) => message.role === "assistant"),
    Stream.map((message): PdfAssistantStreamEvent => ({
      type: "output",
      output: message.content
    })),
    Stream.catchTag("AgentExecutionError", () => Stream.succeed({
      type: "error" as const,
      message: "The AI assistant is unavailable. Please try again."
    }))
  );

  return output.pipe(Stream.concat(Stream.succeed({ type: "done" as const })));
}

/** Creates the PDF assistant orchestration service with deterministic, injectable dependencies. */
export function makePdfAssistantService(options: {
  readonly documents: CanonicalDocumentRepositoryType;
  readonly graphs: Pick<KnowledgeGraphRepositoryType, "get">;
  readonly agent: AgentServiceType;
}): PdfAssistantService {
  /** Selects exactly one task skill from the validated task discriminator. */
  const taskRequest = (
    request: PdfTaskRequest
  ): Effect.Effect<AgentRequest, PdfAssistantPreparationError> => Effect.gen(function* () {
    const document = yield* options.documents.get(request.contentHash);
    const context = yield* resolvePdfSelection(document, request.startOffset, request.endOffset);

    switch (request.task) {
      case "summarize":
        return yield* summarizeSkill(document, context);
      case "simplify":
        return yield* simplifySkill(document, context);
      case "expand":
        return yield* expandSkill(document, context);
    }
  });

  return {
    streamTask: (request) => taskRequest(request).pipe(
      Effect.map((agentRequest) => streamAgentOutput(options.agent, agentRequest))
    ),
    streamChat: (request) => Effect.gen(function* () {
      const document = yield* options.documents.get(request.contentHash);
      const graph = request.contextMode === "graph"
        ? yield* options.graphs.get(request.contentHash).pipe(Effect.match({
          onFailure: () => undefined,
          onSuccess: (readyGraph) => readyGraph
        }))
        : undefined;
      const agentRequest = yield* chatSkill(
        document,
        request.messages,
        request.input,
        graph
      );
      return streamAgentOutput(options.agent, agentRequest);
    })
  };
}

export const PdfAssistantServiceLive = Layer.effect(
  PdfAssistantService,
  Effect.gen(function* () {
    const documents = yield* CanonicalDocumentRepository;
    const graphs = yield* KnowledgeGraphRepository;
    const agent = yield* AgentService;
    return makePdfAssistantService({ documents, graphs, agent });
  })
);
