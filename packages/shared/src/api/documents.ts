import { Schema } from "effect";
import * as Multipart from "effect/unstable/http/Multipart";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/unstable/httpapi";
import {
  CanonicalDocument,
  InvalidPdfError,
  PdfExtractionFailedError,
  PdfDocumentStorageUnavailableError,
  PdfNoSelectableTextError,
  PdfPageLimitExceededError,
  PdfPasswordProtectedError,
  PdfProcessorUnavailableError,
  PdfTooLargeError
} from "../schemas/document.ts";
import { KnowledgeGraphStatus } from "../schemas/knowledge-graph.ts";

const MAX_PDF_BYTES = 50 * 1024 * 1024;

const DocumentExtractionPayload = Schema.Struct({
  file: Multipart.SingleFileSchema
}).pipe(HttpApiSchema.asMultipart({
  maxParts: 1,
  maxFileSize: MAX_PDF_BYTES,
  maxTotalSize: MAX_PDF_BYTES + 1024 * 1024
}));

export class DocumentsApi extends HttpApiGroup.make("documents")
  .add(
    HttpApiEndpoint.post("extract", "/extract", {
      payload: DocumentExtractionPayload,
      success: CanonicalDocument,
      error: [
        InvalidPdfError.pipe(HttpApiSchema.status(400)),
        PdfTooLargeError.pipe(HttpApiSchema.status(413)),
        PdfPageLimitExceededError.pipe(HttpApiSchema.status(422)),
        PdfNoSelectableTextError.pipe(HttpApiSchema.status(422)),
        PdfPasswordProtectedError.pipe(HttpApiSchema.status(422)),
        PdfExtractionFailedError.pipe(HttpApiSchema.status(500)),
        PdfProcessorUnavailableError.pipe(HttpApiSchema.status(502)),
        PdfDocumentStorageUnavailableError.pipe(HttpApiSchema.status(503))
      ]
    }),
    HttpApiEndpoint.get("getKnowledgeGraph", "/:contentHash/knowledge-graph", {
      params: { contentHash: Schema.String },
      success: KnowledgeGraphStatus
    }),
    HttpApiEndpoint.post("retryKnowledgeGraph", "/:contentHash/knowledge-graph/retry", {
      params: { contentHash: Schema.String },
      success: KnowledgeGraphStatus
    })
  )
  .prefix("/documents")
{}
