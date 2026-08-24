import {
  CanonicalDocument,
  type CanonicalDocument as CanonicalDocumentType,
  type DocumentExtractionError,
  ProcessorDocumentExtractionError
} from "@proxus/shared";
import { Context, Effect, Layer, Schema } from "effect";

export interface PdfProcessorUpload {
  readonly bytes: Uint8Array;
  readonly fileName: string;
  readonly contentType: string;
}

export interface PdfProcessorClient {
  readonly extract: (
    upload: PdfProcessorUpload
  ) => Effect.Effect<PdfProcessorExtraction, DocumentExtractionError>;
}

export interface PdfProcessorExtraction {
  readonly document: CanonicalDocumentType;
  readonly analysisDocument: string;
}

export const PdfProcessorClient = Context.Service<PdfProcessorClient>(
  "@proxus/server/documents/PdfProcessorClient"
);

interface PdfProcessorClientOptions {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly fetch: typeof globalThis.fetch;
}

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

/** Parses one processor response body without exposing malformed upstream content. */
function readResponseJson(response: Response): Effect.Effect<unknown, DocumentExtractionError> {
  return Effect.tryPromise({
    try: () => response.json() as Promise<unknown>,
    catch: () => processorUnavailable
  });
}

/** Creates the synchronous HTTP adapter used to send bounded PDF uploads to the processor. */
export function makePdfProcessorClient(options: PdfProcessorClientOptions): PdfProcessorClient {
  const endpoint = `${options.baseUrl.replace(/\/+$/u, "")}/v1/documents/extract`;

  return {
    extract: (upload) => Effect.gen(function* () {
      const form = new FormData();
      form.append(
        "file",
        new Blob([Uint8Array.from(upload.bytes).buffer], { type: upload.contentType }),
        upload.fileName
      );

      const response = yield* Effect.tryPromise({
        try: (signal) => options.fetch(endpoint, {
          method: "POST",
          body: form,
          signal: AbortSignal.any([signal, AbortSignal.timeout(options.timeoutMs)])
        }),
        catch: () => processorUnavailable
      });
      const body = yield* readResponseJson(response);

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
    })
  };
}

export const PdfProcessorClientLive = Layer.succeed(
  PdfProcessorClient,
  makePdfProcessorClient({
    baseUrl: process.env.PDF_PROCESSOR_URL ?? "http://127.0.0.1:8000",
    timeoutMs: Number(process.env.PDF_PROCESSOR_TIMEOUT_MS ?? "120000"),
    fetch: globalThis.fetch
  })
);
