import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import { Schema } from "effect";
import { ApiErrors } from "./errors.ts";
import {
  GeneratePracticeQuestionsInput,
  GeneratePracticeQuestionsResponse,
  SubmitPracticeAnswerInput,
  SubmitPracticeAnswerResponse,
  TopicPractice,
  PracticeBatchState,
  PracticeBatchAnswerResponse,
  StartPracticeBatchInput,
  AnswerPracticeBatchInput,
} from "../schemas/practice.ts";
import {
  OpenGenerateInput,
  OpenPracticeState,
  OpenSubmitInput,
  OpenSubmitResponse,
} from "../schemas/open-practice.ts";

export class PracticeApi extends HttpApiGroup.make("practice")
  .add(
    HttpApiEndpoint.get("get", "/topics/:topicId/practice", {
      params: { topicId: Schema.String },
      success: TopicPractice,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("generate", "/topics/:topicId/practice/questions", {
      params: { topicId: Schema.String },
      payload: GeneratePracticeQuestionsInput,
      success: GeneratePracticeQuestionsResponse,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("submit", "/topics/:topicId/practice/answers", {
      params: { topicId: Schema.String },
      payload: SubmitPracticeAnswerInput,
      success: SubmitPracticeAnswerResponse,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.get("batchGet", "/topics/:topicId/practice/batch", {
      params: { topicId: Schema.String },
      success: PracticeBatchState,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("batchStart", "/topics/:topicId/practice/batch", {
      params: { topicId: Schema.String },
      payload: StartPracticeBatchInput,
      success: PracticeBatchState,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("batchAnswer", "/topics/:topicId/practice/batch/answers", {
      params: { topicId: Schema.String },
      payload: AnswerPracticeBatchInput,
      success: PracticeBatchAnswerResponse,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.get("openGet", "/topics/:topicId/practice/open", {
      params: { topicId: Schema.String },
      success: OpenPracticeState,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("openGenerate", "/topics/:topicId/practice/open/questions", {
      params: { topicId: Schema.String },
      payload: OpenGenerateInput,
      success: OpenPracticeState,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("openSubmit", "/topics/:topicId/practice/open/answers", {
      params: { topicId: Schema.String },
      payload: OpenSubmitInput,
      success: OpenSubmitResponse,
      error: ApiErrors,
    }),
  )
  .prefix("/practice") {}
