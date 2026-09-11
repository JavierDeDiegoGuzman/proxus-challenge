import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import { Schema } from "effect";
import { ApiErrors } from "./errors.ts";
import {
  CreateFinalExamInput,
  FinalExamPreview,
  FinalExamPublic,
  FinalExamResult,
  FinishFinalExamInput,
  SaveFinalExamAnswerInput,
} from "../schemas/final-exam.ts";
export class FinalExamApi extends HttpApiGroup.make("finalExam")
  .add(
    HttpApiEndpoint.get("preview", "/final-exam", { success: FinalExamPreview, error: ApiErrors }),
  )
  .add(
    HttpApiEndpoint.post("create", "/final-exam", {
      payload: CreateFinalExamInput,
      success: FinalExamPublic,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.get("get", "/final-exam/:id", {
      params: { id: Schema.String },
      success: FinalExamPublic,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("answer", "/final-exam/:id/answers", {
      params: { id: Schema.String },
      payload: SaveFinalExamAnswerInput,
      success: FinalExamPublic,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("finish", "/final-exam/:id/finish", {
      params: { id: Schema.String },
      payload: FinishFinalExamInput,
      success: FinalExamResult,
      error: ApiErrors,
    }),
  )
  .prefix("/practice") {}
