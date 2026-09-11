import { Schema } from "effect";

const Audio = Schema.String.check(
  Schema.makeFilter((value) => value.length > 0 && value.length <= 14_000_000),
);
const Mime = Schema.Literals(["audio/webm", "audio/ogg", "audio/wav", "audio/mp4", "audio/mpeg"]);
export const TranscribeAudioInput = Schema.Struct({
  audioBase64: Audio,
  mimeType: Mime,
});
export const TranscribeAudioResponse = Schema.Struct({
  transcript: Schema.String,
});
