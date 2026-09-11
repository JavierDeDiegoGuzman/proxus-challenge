import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import { ApiErrors } from "./errors.ts";
import { TranscribeAudioInput, TranscribeAudioResponse } from "../schemas/transcription.ts";

export class TranscriptionApi extends HttpApiGroup.make("transcription")
  .add(
    HttpApiEndpoint.post("transcribe", "/transcription", {
      payload: TranscribeAudioInput,
      success: TranscribeAudioResponse,
      error: ApiErrors,
    }),
  )
  .prefix("/explain") {}
