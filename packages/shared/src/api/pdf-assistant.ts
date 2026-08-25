import { Effect, Schema } from "effect";
import { AgentMessage } from "../schemas/agent-message.ts";
import { PdfDocumentStorageUnavailableError } from "../schemas/document.ts";

export const PdfTask = Schema.Literals(["summarize", "simplify", "expand"]);
export type PdfTask = typeof PdfTask.Type;

export const PdfTaskRequest = Schema.Struct({
  contentHash: Schema.String,
  startOffset: Schema.Int,
  endOffset: Schema.Int,
  task: PdfTask
});
export type PdfTaskRequest = typeof PdfTaskRequest.Type;

export const PdfChatRequest = Schema.Struct({
  contentHash: Schema.String,
  // Legacy requests default to the PDF-only path and can never opt into graph context implicitly.
  contextMode: Schema.Union([Schema.Literal("text"), Schema.Literal("graph")]).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed("text"))
  ),
  messages: Schema.Array(AgentMessage),
  input: Schema.String
});
export type PdfChatRequest = typeof PdfChatRequest.Type;

export const PdfAssistantStreamEvent = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("output"),
    output: Schema.String
  }),
  Schema.Struct({
    type: Schema.Literal("error"),
    message: Schema.String
  }),
  Schema.Struct({
    type: Schema.Literal("done")
  })
]);
export type PdfAssistantStreamEvent = typeof PdfAssistantStreamEvent.Type;

const PdfAssistantErrorFields = {
  message: Schema.String,
  details: Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Number]))
} as const;

export const PdfDocumentNotFoundError = Schema.Struct({
  code: Schema.Literal("PDF_DOCUMENT_NOT_FOUND"),
  ...PdfAssistantErrorFields
});

export const PdfInvalidSelectionError = Schema.Struct({
  code: Schema.Literal("PDF_INVALID_SELECTION"),
  ...PdfAssistantErrorFields
});

export const PdfAssistantUnavailableError = Schema.Struct({
  code: Schema.Literal("PDF_ASSISTANT_UNAVAILABLE"),
  ...PdfAssistantErrorFields
});

export const PdfAssistantRequestError = Schema.Union([
  PdfDocumentNotFoundError,
  PdfInvalidSelectionError,
  PdfAssistantUnavailableError,
  PdfDocumentStorageUnavailableError
]);
export type PdfAssistantRequestError = typeof PdfAssistantRequestError.Type;
