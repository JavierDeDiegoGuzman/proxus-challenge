import { Schema } from "effect";

export const CanonicalPage = Schema.Struct({
  pageNumber: Schema.Int,
  text: Schema.String,
  startOffset: Schema.Int,
  endOffset: Schema.Int
});
export type CanonicalPage = typeof CanonicalPage.Type;

export const CanonicalDocument = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  contentHash: Schema.String,
  pageCount: Schema.Int,
  offsetEncoding: Schema.Literal("utf-16"),
  pageSeparator: Schema.Literal("\n\n"),
  text: Schema.String,
  pages: Schema.Array(CanonicalPage)
});
export type CanonicalDocument = typeof CanonicalDocument.Type;

const DocumentExtractionErrorFields = {
  message: Schema.String,
  details: Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Number]))
} as const;

export const InvalidPdfError = Schema.Struct({
  code: Schema.Literal("INVALID_PDF"),
  ...DocumentExtractionErrorFields
});

export const PdfTooLargeError = Schema.Struct({
  code: Schema.Literal("PDF_TOO_LARGE"),
  ...DocumentExtractionErrorFields
});

export const PdfPageLimitExceededError = Schema.Struct({
  code: Schema.Literal("PDF_PAGE_LIMIT_EXCEEDED"),
  ...DocumentExtractionErrorFields
});

export const PdfNoSelectableTextError = Schema.Struct({
  code: Schema.Literal("PDF_NO_SELECTABLE_TEXT"),
  ...DocumentExtractionErrorFields
});

export const PdfPasswordProtectedError = Schema.Struct({
  code: Schema.Literal("PDF_PASSWORD_PROTECTED"),
  ...DocumentExtractionErrorFields
});

export const PdfExtractionFailedError = Schema.Struct({
  code: Schema.Literal("PDF_EXTRACTION_FAILED"),
  ...DocumentExtractionErrorFields
});

export const PdfProcessorUnavailableError = Schema.Struct({
  code: Schema.Literal("PDF_PROCESSOR_UNAVAILABLE"),
  ...DocumentExtractionErrorFields
});

export const PdfDocumentStorageUnavailableError = Schema.Struct({
  code: Schema.Literal("PDF_DOCUMENT_STORAGE_UNAVAILABLE"),
  ...DocumentExtractionErrorFields
});
export type PdfDocumentStorageUnavailableError = typeof PdfDocumentStorageUnavailableError.Type;

export const ProcessorDocumentExtractionError = Schema.Union([
  InvalidPdfError,
  PdfTooLargeError,
  PdfPageLimitExceededError,
  PdfNoSelectableTextError,
  PdfPasswordProtectedError,
  PdfExtractionFailedError
]);
export type ProcessorDocumentExtractionError = typeof ProcessorDocumentExtractionError.Type;

export const DocumentExtractionError = Schema.Union([
  ProcessorDocumentExtractionError,
  PdfProcessorUnavailableError,
  PdfDocumentStorageUnavailableError
]);
export type DocumentExtractionError = typeof DocumentExtractionError.Type;
