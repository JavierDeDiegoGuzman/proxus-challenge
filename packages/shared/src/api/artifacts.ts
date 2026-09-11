import { ApiErrors } from "./errors.ts";
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import {
  PublicArtifact,
  ArtifactAttempt,
  ArtifactListResponse,
  SubmitAttemptInput,
} from "../schemas/artifact.ts";

const ArtifactKindQuery = Schema.Struct({
  kind: Schema.optional(
    Schema.Union([Schema.Literal("note"), Schema.Literal("quiz"), Schema.Literal("test")]),
  ),
});

export class ArtifactsApi extends HttpApiGroup.make("artifacts")
  .add(
    HttpApiEndpoint.get("list", "/", {
      query: ArtifactKindQuery,
      success: ArtifactListResponse,
      error: ApiErrors,
    }),
    HttpApiEndpoint.get("get", "/:id", {
      params: {
        id: Schema.String,
      },
      success: PublicArtifact,
      error: ApiErrors,
    }),
    HttpApiEndpoint.post("submit", "/:id/submit", {
      params: {
        id: Schema.String,
      },
      payload: SubmitAttemptInput,
      success: ArtifactAttempt,
      error: ApiErrors,
    }),
  )
  .prefix("/artifacts") {}
