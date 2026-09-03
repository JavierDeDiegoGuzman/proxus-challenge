import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import {
  Artifact,
  ArtifactListResponse,
  GradedEssayAttempt,
  GradedQuizAttempt,
  GradedTestAttempt,
  SubmitAttemptInput,
  SubmitEssayAttemptInput
} from "../schemas/artifact.ts";

const ArtifactKindQuery = Schema.Struct({
  kind: Schema.optional(Schema.Union([
    Schema.Literal("note"),
    Schema.Literal("quiz"),
    Schema.Literal("test"),
    Schema.Literal("essay")
  ]))
});

export class ArtifactsApi extends HttpApiGroup.make("artifacts")
  .add(
    HttpApiEndpoint.get("list", "/", {
      query: ArtifactKindQuery,
      success: ArtifactListResponse
    }),
    HttpApiEndpoint.get("get", "/:id", {
      params: {
        id: Schema.String
      },
      success: Artifact
    }),
    HttpApiEndpoint.delete("delete", "/:id", {
      params: {
        id: Schema.String
      }
    }),
    HttpApiEndpoint.post("submit", "/:id/submit", {
      params: {
        id: Schema.String
      },
      payload: SubmitAttemptInput,
      success: Schema.Union([GradedQuizAttempt, GradedTestAttempt])
    }),
    HttpApiEndpoint.post("submitEssay", "/:id/submit-essay", {
      params: {
        id: Schema.String
      },
      payload: SubmitEssayAttemptInput,
      success: GradedEssayAttempt
    })
  )
  .prefix("/artifacts")
  {}
