import { Schema } from "effect";
import { PdfMaterial } from "./material.ts";
import { StudyTopic } from "./topic.ts";

export const MaterialUploadOutcome = Schema.Struct({
  requestId: Schema.String,
  fileName: Schema.String,
  status: Schema.Literals(["ready", "error"]),
  material: Schema.NullOr(PdfMaterial),
  topic: Schema.NullOr(StudyTopic),
  message: Schema.String,
});
export type MaterialUploadOutcome = typeof MaterialUploadOutcome.Type;

export const MaterialUploadResponse = Schema.Struct({
  limitBytes: Schema.Int,
  uploads: Schema.Array(MaterialUploadOutcome),
});
export type MaterialUploadResponse = typeof MaterialUploadResponse.Type;
