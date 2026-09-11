import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import { Schema } from "effect";
import { ApiErrors } from "./errors.ts";
import {
  DailyCloseState,
  PendingDailyCloseState,
  SaveDailyClose,
  UpdateDailyClose,
} from "../schemas/daily-close.ts";

export class DailyCloseApi extends HttpApiGroup.make("daily-close")
  .add(
    HttpApiEndpoint.get("get", "/topics/:topicId/daily-close", {
      params: { topicId: Schema.String },
      success: DailyCloseState,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("save", "/topics/:topicId/daily-close", {
      params: { topicId: Schema.String },
      payload: SaveDailyClose,
      success: DailyCloseState,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.get("pending", "/pending", {
      success: PendingDailyCloseState,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("resume", "/topics/:topicId/daily-close/:closeId/resume", {
      params: { topicId: Schema.String, closeId: Schema.String },
      payload: UpdateDailyClose,
      success: DailyCloseState,
      error: ApiErrors,
    }),
  )
  .add(
    HttpApiEndpoint.post("dismiss", "/topics/:topicId/daily-close/:closeId/dismiss", {
      params: { topicId: Schema.String, closeId: Schema.String },
      payload: UpdateDailyClose,
      success: DailyCloseState,
      error: ApiErrors,
    }),
  )
  .prefix("/daily-close") {}
