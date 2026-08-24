import {
  PdfAssistantStreamEvent,
  PdfChatRequest,
  PdfTaskRequest,
  type PdfAssistantRequestError,
  type PdfAssistantStreamEvent as PdfAssistantStreamEventType
} from "@proxus/shared";
import { Effect, Layer, Schema, Stream } from "effect";
import {
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse
} from "effect/unstable/http";
import {
  PdfAssistantService,
  type PdfAssistantPreparationError
} from "../../domain/agents/pdf-assistant/pdf-assistant-service.ts";

const encoder = new TextEncoder();

/** Encodes one validated assistant event as a complete NDJSON record. */
function encodeAssistantEvent(event: PdfAssistantStreamEventType): Uint8Array {
  const encoded = Schema.encodeSync(PdfAssistantStreamEvent)(event);
  return encoder.encode(`${JSON.stringify(encoded)}\n`);
}

/** Creates the shared unbuffered HTTP response for an already prepared assistant stream. */
function assistantStreamResponse(
  stream: Stream.Stream<PdfAssistantStreamEventType>
): HttpServerResponse.HttpServerResponse {
  return HttpServerResponse.stream(stream.pipe(Stream.map(encodeAssistantEvent)), {
    contentType: "application/x-ndjson",
    headers: {
      "cache-control": "no-cache",
      "x-accel-buffering": "no"
    }
  });
}

/** Maps preparation failures to stable public JSON errors before streaming response headers begin. */
function assistantErrorResponse(error: PdfAssistantPreparationError): HttpServerResponse.HttpServerResponse {
  let status: number;
  let body: PdfAssistantRequestError;

  switch (error._tag) {
    case "CanonicalDocumentNotFound":
      status = 404;
      body = {
        code: "PDF_DOCUMENT_NOT_FOUND",
        message: "The referenced PDF document was not found.",
        details: {}
      };
      break;
    case "InvalidPdfSelection":
      status = 422;
      body = {
        code: "PDF_INVALID_SELECTION",
        message: error.reason,
        details: error.wordCount === undefined ? {} : { wordCount: error.wordCount }
      };
      break;
    case "CanonicalDocumentStorageError":
    case "CanonicalDocumentSerializationError":
      status = 503;
      body = {
        code: "PDF_DOCUMENT_STORAGE_UNAVAILABLE",
        message: "The referenced PDF document is temporarily unavailable.",
        details: {}
      };
      break;
    case "PdfPromptRenderError":
      status = 502;
      body = {
        code: "PDF_ASSISTANT_UNAVAILABLE",
        message: "The AI assistant is unavailable. Please try again.",
        details: {}
      };
      break;
  }

  return HttpServerResponse.jsonUnsafe(body, { status });
}

const TaskRoute = HttpRouter.add("POST", "/api/tasks", () => Effect.gen(function* () {
  const request = yield* HttpServerRequest.schemaBodyJson(PdfTaskRequest);
  const assistant = yield* PdfAssistantService;

  return yield* assistant.streamTask(request).pipe(Effect.match({
    onFailure: assistantErrorResponse,
    onSuccess: assistantStreamResponse
  }));
}));

const ChatRoute = HttpRouter.add("POST", "/api/chat", () => Effect.gen(function* () {
  const request = yield* HttpServerRequest.schemaBodyJson(PdfChatRequest);
  const assistant = yield* PdfAssistantService;

  return yield* assistant.streamChat(request).pipe(Effect.match({
    onFailure: assistantErrorResponse,
    onSuccess: assistantStreamResponse
  }));
}));

export const PdfAssistantRoutes = Layer.mergeAll(TaskRoute, ChatRoute);
