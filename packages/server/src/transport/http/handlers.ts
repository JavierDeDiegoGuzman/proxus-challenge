import { Effect, Layer } from "effect";
import { HttpApiBuilder } from "effect/unstable/httpapi";
import { ProxusApi } from "@proxus/shared";
import { TutorChatService } from "../../domain/agents/academic-tutor/tutor-chat-service.ts";
import {
  ArtifactRepository,
  GradedEssayAttempt,
  GradedQuizAttempt,
  GradedTestAttempt,
  type Artifact
} from "../../domain/artifacts/artifact.ts";
import { EssayGraderService } from "../../domain/artifacts/essay-grader.ts";
import { MaterialRepository } from "../../domain/materials/material.ts";

export const TutorHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "tutor",
  Effect.fn(function* (handlers) {
    const tutor = yield* TutorChatService;

    return handlers.handle("chat", ({ payload }) =>
      tutor.sendMessage(payload).pipe(Effect.orDie)
    );
  })
);

export const MaterialsHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "materials",
  Effect.fn(function* (handlers) {
    const materials = yield* MaterialRepository;

    return handlers
      .handle("list", () => materials.list().pipe(
        Effect.map((items) => ({ materials: items })),
        Effect.orDie
      ))
      .handle("get", ({ params }) => materials.get(params.id).pipe(Effect.orDie))
      .handle("pages", ({ params }) => Effect.gen(function* () {
        const material = yield* materials.get(params.id);
        const allPages = Array.from({ length: material.pageCount }, (_, i) => i + 1);
        return yield* materials.renderPages(params.id, allPages);
      }).pipe(Effect.orDie))
      .handle("rename", ({ params, payload }) =>
        materials.rename(params.id, payload.title).pipe(Effect.orDie)
      )
      .handle("delete", ({ params }) =>
        materials.delete(params.id).pipe(Effect.orDie)
      )
      .handle("listDirectories", () =>
        materials.listDirectories().pipe(
          Effect.map((directories) => ({ directories })),
          Effect.orDie
        )
      )
      .handle("createDirectory", ({ payload }) =>
        materials.createDirectory(payload.path).pipe(Effect.orDie)
      )
      .handle("move", ({ params, payload }) =>
        materials.move(params.id, payload.directory).pipe(Effect.orDie)
      );
  })
);

const artifactSummary = (artifact: Artifact) => ({
  id: artifact.id,
  kind: artifact.kind,
  title: artifact.title
});

export const ArtifactsHttpHandlers = HttpApiBuilder.group(
  ProxusApi,
  "artifacts",
  Effect.fn(function* (handlers) {
    const artifacts = yield* ArtifactRepository;
    const grader = yield* EssayGraderService;

    return handlers
      .handle("list", ({ query }) => artifacts.listArtifacts({ kind: query.kind }).pipe(
        Effect.map((items) => ({ artifacts: items.map(artifactSummary) })),
        Effect.orDie
      ))
      .handle("get", ({ params }) => artifacts.getArtifact(params.id).pipe(Effect.orDie))
      .handle("delete", ({ params }) => artifacts.deleteArtifact(params.id).pipe(Effect.orDie))
      .handle("submit", ({ params, payload }) => artifacts.submitAttempt({
        ...payload,
        artifactId: params.id
      }).pipe(
        Effect.flatMap((attempt) => artifacts.gradeAttempt(attempt.id)),
        Effect.map((graded) => graded as GradedQuizAttempt | GradedTestAttempt),
        Effect.orDie
      ))
      .handle("submitEssay", ({ params, payload }) => Effect.gen(function* () {
        const ungraded = yield* artifacts.submitEssayAttempt({
          ...payload,
          artifactId: params.id
        });
        const artifact = yield* artifacts.getArtifact(params.id);
        if (artifact.kind !== "essay") {
          return yield* Effect.die(new Error("Artifact is not an essay"));
        }
        const corrections = yield* grader.gradeEssay(artifact as Extract<Artifact, { readonly kind: "essay" }>, ungraded.answers);
        const score = corrections.reduce((sum, c) => sum + c.score, 0);
        const maxScore = corrections.length;
        const graded: GradedEssayAttempt = {
          ...ungraded,
          status: "graded",
          score: Math.round(score * 100) / 100,
          maxScore,
          summary: `${Math.round(score * 100) / 100}/${maxScore} points`,
          corrections
        };
        yield* artifacts.saveAttempt(graded);
        return graded;
      }).pipe(Effect.orDie));
  })
);

export const HttpHandlersLive = Layer.mergeAll(
  TutorHttpHandlers,
  MaterialsHttpHandlers,
  ArtifactsHttpHandlers
);
