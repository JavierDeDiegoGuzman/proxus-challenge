import {
  PdfAssistantStreamEvent,
  type PdfAssistantStreamEvent as PdfAssistantStreamEventType,
  type PdfChatRequest,
  type PdfTaskRequest
} from "@proxus/shared";
import { Schema } from "effect";
import { streamNdjson } from "../../api-client/stream-ndjson.ts";

const PdfAssistantEventFromJson = Schema.fromJsonString(PdfAssistantStreamEvent);
const decodeEvent = Schema.decodeUnknownSync(PdfAssistantEventFromJson);

/** Streams incremental output for one summarize, simplify, or expand task. */
export function streamPdfTask(
  input: PdfTaskRequest,
  signal?: AbortSignal
): AsyncGenerator<PdfAssistantStreamEventType> {
  return streamNdjson({ path: "/api/tasks", payload: input, decode: decodeEvent, signal });
}

/** Streams incremental output for one PDF-grounded chat turn. */
export function streamPdfChat(
  input: PdfChatRequest,
  signal?: AbortSignal
): AsyncGenerator<PdfAssistantStreamEventType> {
  return streamNdjson({ path: "/api/chat", payload: input, decode: decodeEvent, signal });
}
