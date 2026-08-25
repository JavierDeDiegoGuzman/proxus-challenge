import {
  CanonicalDocument,
  type CanonicalDocument as CanonicalDocumentType,
  type DocumentExtractionError,
  KnowledgeGraph,
  type KnowledgeGraph as KnowledgeGraphType,
  ProcessorDocumentExtractionError
} from "@proxus/shared";
import { request as undiciRequest } from "@effect/platform-node/Undici";
import { Context, Data, Effect, Layer, Schema } from "effect";

export interface PdfProcessorUpload {
  readonly bytes: Uint8Array;
  readonly fileName: string;
  readonly contentType: string;
}

export interface PdfProcessorClient {
  readonly extract: (
    upload: PdfProcessorUpload
  ) => Effect.Effect<PdfProcessorExtraction, DocumentExtractionError>;
  readonly extractGraph: (
    request: PdfProcessorGraphRequest
  ) => Effect.Effect<KnowledgeGraphType, PdfKnowledgeGraphProcessorError>;
}

export interface PdfProcessorExtraction {
  readonly document: CanonicalDocumentType;
  readonly analysisDocument: string;
}

export interface PdfProcessorGraphRequest {
  readonly contentHash: string;
  readonly analysisDocument: string;
}

export class PdfKnowledgeGraphProcessorError extends Data.TaggedError(
  "PdfKnowledgeGraphProcessorError"
)<{
  readonly reason: unknown;
}> {}

export const PdfProcessorClient = Context.Service<PdfProcessorClient>(
  "@proxus/server/documents/PdfProcessorClient"
);

interface PdfProcessorClientOptions {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly graphTimeoutMs: number;
  readonly fetch: typeof globalThis.fetch;
  readonly requestGraph?: GraphRequester;
}

type GraphRequester = (
  endpoint: string,
  request: PdfProcessorGraphRequest,
  signal: AbortSignal,
  timeoutMs: number
) => Promise<Response>;

const processorUnavailable: DocumentExtractionError = {
  code: "PDF_PROCESSOR_UNAVAILABLE",
  message: "The PDF processing service is unavailable.",
  details: {}
};

const ProcessorExtraction = Schema.Struct({
  document: CanonicalDocument,
  analysisDocument: Schema.String
});

const expectedStatusByCode = {
  INVALID_PDF: 400,
  PDF_TOO_LARGE: 413,
  PDF_PAGE_LIMIT_EXCEEDED: 422,
  PDF_NO_SELECTABLE_TEXT: 422,
  PDF_PASSWORD_PROTECTED: 422,
  PDF_EXTRACTION_FAILED: 500
} as const;

/** Parses one processor response body and maps malformed JSON to the supplied boundary error. */
function readResponseJson<ErrorType>(
  response: Response,
  error: ErrorType
): Effect.Effect<unknown, ErrorType> {
  return Effect.tryPromise({
    try: () => response.json() as Promise<unknown>,
    catch: () => error
  });
}

/** Sends long-running graph work without Undici's implicit five-minute header timeout. */
async function requestGraphWithUndici(
  endpoint: string,
  request: PdfProcessorGraphRequest,
  signal: AbortSignal,
  timeoutMs: number
): Promise<Response> {
  const response = await undiciRequest(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
    signal,
    headersTimeout: timeoutMs,
    bodyTimeout: timeoutMs
  });
  return new Response(await response.body.arrayBuffer(), { status: response.statusCode });
}

/** Creates the synchronous HTTP adapter used to send bounded PDF uploads to the processor. */
export function makePdfProcessorClient(options: PdfProcessorClientOptions): PdfProcessorClient {
  const baseUrl = options.baseUrl.replace(/\/+$/u, "");
  const documentEndpoint = `${baseUrl}/v1/documents/extract`;
  const graphEndpoint = `${baseUrl}/v1/graphs/extract`;
  const requestGraph = options.requestGraph ?? ((endpoint, request, signal) =>
    options.fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal
    }));

  return {
    extract: (upload) => Effect.gen(function* () {
      const form = new FormData();
      form.append(
        "file",
        new Blob([Uint8Array.from(upload.bytes).buffer], { type: upload.contentType }),
        upload.fileName
      );

      const response = yield* Effect.tryPromise({
        try: (signal) => options.fetch(documentEndpoint, {
          method: "POST",
          body: form,
          signal: AbortSignal.any([signal, AbortSignal.timeout(options.timeoutMs)])
        }),
        catch: () => processorUnavailable
      });
      const body = yield* readResponseJson(response, processorUnavailable);

      if (response.ok) {
        return yield* Schema.decodeUnknownEffect(ProcessorExtraction)(body).pipe(
          Effect.mapError(() => processorUnavailable)
        );
      }

      const error = yield* Schema.decodeUnknownEffect(ProcessorDocumentExtractionError)(body).pipe(
        Effect.mapError(() => processorUnavailable)
      );
      if (expectedStatusByCode[error.code] !== response.status) {
        return yield* Effect.fail(processorUnavailable);
      }

      return yield* Effect.fail(error);
    }),
    extractGraph: (request) => Effect.gen(function* () {
      const graphError = new PdfKnowledgeGraphProcessorError({
        reason: "The graph processor did not return a valid graph."
      });
      const response = yield* Effect.tryPromise({
        try: (signal) => requestGraph(
          graphEndpoint,
          request,
          AbortSignal.any([signal, AbortSignal.timeout(options.graphTimeoutMs)]),
          options.graphTimeoutMs
        ),
        catch: (reason) => new PdfKnowledgeGraphProcessorError({ reason })
      });
      if (!response.ok) {
        return yield* new PdfKnowledgeGraphProcessorError({
          reason: `Unexpected graph processor status ${response.status}`
        });
      }

      const body = yield* readResponseJson(response, graphError);
      const graph = yield* Schema.decodeUnknownEffect(KnowledgeGraph)(body).pipe(
        Effect.mapError(() => graphError)
      );
      if (graph.contentHash !== request.contentHash) {
        return yield* graphError;
      }
      return graph;
    })
  };
}

export const PdfProcessorClientLive = Layer.succeed(
  PdfProcessorClient,
  makePdfProcessorClient({
    baseUrl: process.env.TYPESCRIPT_BACKEND_PDF_PROCESSOR_URL ?? "http://127.0.0.1:8000",
    timeoutMs: Number(process.env.TYPESCRIPT_BACKEND_PDF_EXTRACTION_TIMEOUT_MS ?? "120000"),
    graphTimeoutMs: Number(process.env.TYPESCRIPT_BACKEND_PDF_GRAPH_TIMEOUT_MS ?? "600000"),
    fetch: globalThis.fetch,
    requestGraph: requestGraphWithUndici
  })
);
