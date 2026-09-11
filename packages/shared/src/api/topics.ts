import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import { Schema } from "effect";
import { ApiErrors } from "./errors.ts";
import {
  PrepareTopicInput,
  PrepareTopicResponse,
  StudyTopic,
  TopicListResponse,
} from "../schemas/topic.ts";

export class TopicsApi extends HttpApiGroup.make("topics")
  .add(
    HttpApiEndpoint.get("list", "/", {
      success: TopicListResponse,
      error: ApiErrors,
    }),
    HttpApiEndpoint.get("get", "/:id", {
      params: { id: Schema.String },
      success: StudyTopic,
      error: ApiErrors,
    }),
    HttpApiEndpoint.post("prepare", "/prepare", {
      payload: PrepareTopicInput,
      success: PrepareTopicResponse,
      error: ApiErrors,
    }),
  )
  .prefix("/topics") {}
