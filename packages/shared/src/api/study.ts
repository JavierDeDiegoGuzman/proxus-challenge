import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import { Schema } from "effect";
import { ApiErrors } from "./errors.ts";
import {
  GenerateStudyInput,
  GenerateStudyResponse,
  StudyState,
  SubmitStudyAnswerInput,
  SubmitStudyAnswerResponse,
} from "../schemas/study.ts";

export class StudyApi extends HttpApiGroup.make("study")
  .add(
    HttpApiEndpoint.get("get", "/topics/:topicId/study", {
      params: { topicId: Schema.String },
      success: StudyState,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("generate", "/topics/:topicId/study/generate", {
      params: { topicId: Schema.String },
      payload: GenerateStudyInput,
      success: GenerateStudyResponse,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("submit", "/topics/:topicId/study/answers", {
      params: { topicId: Schema.String },
      payload: SubmitStudyAnswerInput,
      success: SubmitStudyAnswerResponse,
      error: ApiErrors,
    }),
  )
  .prefix("/study") {}
