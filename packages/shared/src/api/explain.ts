import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import { Schema } from "effect";
import { ApiErrors } from "./errors.ts";
import {
  ExplainState,
  FinishExplainInput,
  FinishExplainResponse,
  SendExplainMessageInput,
  SendExplainMessageResponse,
  StartExplainInput,
  StartExplainResponse,
} from "../schemas/explain.ts";

export class ExplainApi extends HttpApiGroup.make("explain")
  .add(
    HttpApiEndpoint.get("get", "/topics/:topicId/explain", {
      params: { topicId: Schema.String },
      success: ExplainState,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("start", "/topics/:topicId/explain/sessions", {
      params: { topicId: Schema.String },
      payload: StartExplainInput,
      success: StartExplainResponse,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("send", "/topics/:topicId/explain/sessions/:sessionId/messages", {
      params: { topicId: Schema.String, sessionId: Schema.String },
      payload: SendExplainMessageInput,
      success: SendExplainMessageResponse,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("finish", "/topics/:topicId/explain/sessions/:sessionId/finish", {
      params: { topicId: Schema.String, sessionId: Schema.String },
      payload: FinishExplainInput,
      success: FinishExplainResponse,
      error: ApiErrors,
    }),
  )
  .prefix("/explain") {}
