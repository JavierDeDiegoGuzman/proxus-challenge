import { Schema } from "effect";
import { TutorChatStreamEvent, type TutorChatRequest, type TutorChatStreamEvent as TutorChatStreamEventType } from "@proxus/shared";
import { streamNdjson } from "../../api-client/stream-ndjson.ts";

const TutorChatStreamEventFromJsonString = Schema.fromJsonString(TutorChatStreamEvent);
const decodeEvent = Schema.decodeUnknownSync(TutorChatStreamEventFromJsonString);

/** Streams tutor events through the shared cancellable NDJSON browser transport. */
export function streamTutorMessage(
  input: TutorChatRequest,
  signal?: AbortSignal
): AsyncGenerator<TutorChatStreamEventType> {
  return streamNdjson({
    path: "/api/tutor/chat/stream",
    payload: input,
    decode: decodeEvent,
    signal
  });
}
