import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import { Schema } from "effect";
import { ApiErrors } from "./errors.ts";
import { RecallState, SubmitRecallInput, SubmitRecallResponse } from "../schemas/recall.ts";
export class RecallApi extends HttpApiGroup.make("recall")
  .add(
    HttpApiEndpoint.get("get", "/topics/:topicId/recall", {
      params: { topicId: Schema.String },
      success: RecallState,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("submit", "/topics/:topicId/recall/answers", {
      params: { topicId: Schema.String },
      payload: SubmitRecallInput,
      success: SubmitRecallResponse,
      error: ApiErrors,
    }),
  )
  .prefix("/recall") {}
