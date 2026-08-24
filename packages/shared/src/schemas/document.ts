import { Schema } from "effect";

const CanonicalRangeFields = {
  startOffset: Schema.Int,
  endOffset: Schema.Int
} as const;

export const CanonicalHeadingBlock = Schema.Struct({
  type: Schema.Literal("heading"),
  level: Schema.Int,
  ...CanonicalRangeFields
});
export type CanonicalHeadingBlock = typeof CanonicalHeadingBlock.Type;

export const CanonicalParagraphBlock = Schema.Struct({
  type: Schema.Literal("paragraph"),
  ...CanonicalRangeFields
});
export type CanonicalParagraphBlock = typeof CanonicalParagraphBlock.Type;

export const CanonicalListItemBlock = Schema.Struct({
  type: Schema.Literal("listItem"),
  depth: Schema.Int,
  enumerated: Schema.Boolean,
  marker: Schema.String,
  ...CanonicalRangeFields
});
export type CanonicalListItemBlock = typeof CanonicalListItemBlock.Type;

export const CanonicalCodeBlock = Schema.Struct({
  type: Schema.Literal("code"),
  language: Schema.NullOr(Schema.String),
  ...CanonicalRangeFields
});
export type CanonicalCodeBlock = typeof CanonicalCodeBlock.Type;

export const CanonicalFormulaBlock = Schema.Struct({
  type: Schema.Literal("formula"),
  ...CanonicalRangeFields
});
export type CanonicalFormulaBlock = typeof CanonicalFormulaBlock.Type;

export const CanonicalTableCell = Schema.Struct({
  row: Schema.Int,
  column: Schema.Int,
  rowSpan: Schema.Int,
  columnSpan: Schema.Int,
  header: Schema.Boolean,
  ...CanonicalRangeFields
});
export type CanonicalTableCell = typeof CanonicalTableCell.Type;

export const CanonicalTableBlock = Schema.Struct({
  type: Schema.Literal("table"),
  rowCount: Schema.Int,
  columnCount: Schema.Int,
  cells: Schema.Array(CanonicalTableCell),
  ...CanonicalRangeFields
});
export type CanonicalTableBlock = typeof CanonicalTableBlock.Type;

export const CanonicalBlock = Schema.Union([
  CanonicalHeadingBlock,
  CanonicalParagraphBlock,
  CanonicalListItemBlock,
  CanonicalCodeBlock,
  CanonicalFormulaBlock,
  CanonicalTableBlock
]);
export type CanonicalBlock = typeof CanonicalBlock.Type;

export const CanonicalPage = Schema.Struct({
  pageNumber: Schema.Int,
  blocks: Schema.Array(CanonicalBlock),
  ...CanonicalRangeFields
});
export type CanonicalPage = typeof CanonicalPage.Type;

export const CanonicalDocument = Schema.Struct({
  schemaVersion: Schema.Literal(2),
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
