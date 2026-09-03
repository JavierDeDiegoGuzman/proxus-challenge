import { Effect, Layer } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ArtifactRepository } from "./src/domain/artifacts/artifact.ts";
import { EssayGraderService, EssayGraderServiceLive } from "./src/domain/artifacts/essay-grader.ts";
import { GeminiModel } from "./src/domain/agents/gemini.ts";
import { FileArtifactRepository } from "./src/infra/artifacts/file-artifact-repository.ts";

const ARTIFACT_ID = "3844ac9f-cf6c-43a7-a1e1-fed8a972c4ab";

const program = Effect.gen(function* () {
  const artifacts = yield* ArtifactRepository;
  const grader = yield* EssayGraderService;

  const artifact = yield* artifacts.getArtifact(ARTIFACT_ID);
  console.log("artifact kind:", artifact.kind);
  if (artifact.kind !== "essay") {
    return yield* Effect.die(new Error("not an essay"));
  }

  const answers = artifact.questions.map((q, i) => ({
    questionId: q.id,
    answer: `Respuesta de prueba numero ${i + 1} sobre el tema.`
  }));

  const ungraded = yield* artifacts.submitEssayAttempt({
    artifactKind: "essay",
    artifactId: ARTIFACT_ID,
    answers
  });
  console.log("ungraded attempt created:", ungraded.id);

  const corrections = yield* grader.gradeEssay(artifact, ungraded.answers);
  console.log("corrections:", JSON.stringify(corrections, null, 2));

  const score = corrections.reduce((sum, c) => sum + c.score, 0);
  const maxScore = corrections.length;
  const graded = {
    ...ungraded,
    status: "graded" as const,
    score: Math.round(score * 100) / 100,
    maxScore,
    summary: `${Math.round(score * 100) / 100}/${maxScore} points`,
    corrections
  };
  yield* artifacts.saveAttempt(graded);
  console.log("graded attempt saved:", graded.id);
  return graded;
});

const Main = program.pipe(
  Effect.provide(EssayGraderServiceLive),
  Effect.provide(
    FileArtifactRepository.layer(".data/artifacts").pipe(Layer.provide(NodeServices.layer))
  ),
  Effect.provide(GeminiModel)
);

Effect.runPromise(Main).then(
  () => console.log("DONE OK"),
  (err) => {
    console.error("PROGRAM FAILED");
    console.error(err);
    process.exit(1);
  }
);
