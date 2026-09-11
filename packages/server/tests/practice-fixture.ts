import { Effect, Layer } from "effect";
import { PracticeRepository, PracticeService } from "../src/domain/practice/practice.ts";
import { StudyService } from "../src/domain/study/study.ts";
import { RecallService } from "../src/domain/recall/recall.ts";

const unusedPracticeRepositoryLayer = Layer.succeed(PracticeRepository)({
  get: () => Effect.die("Practice repository is not used by this test"),
  addQuestions: () => Effect.die("Practice repository is not used by this test"),
  submitAnswer: () => Effect.die("Practice repository is not used by this test"),
  getOpen: () => Effect.die("Practice repository is not used by this test"),
  addOpenQuestions: () => Effect.die("Practice repository is not used by this test"),
  submitOpenAnswer: () => Effect.die("Practice repository is not used by this test"),
});

export const unusedPracticeServiceLayer = Layer.mergeAll(
  Layer.succeed(PracticeService)({
    get: () => Effect.die("Practice service is not used by this test"),
    generate: () => Effect.die("Practice service is not used by this test"),
    submit: () => Effect.die("Practice service is not used by this test"),
  }),
  Layer.succeed(StudyService)({
    get: () => Effect.die("Study service is not used by this test"),
    generate: () => Effect.die("Study service is not used by this test"),
    submit: () => Effect.die("Study service is not used by this test"),
  }),
  Layer.succeed(RecallService)({
    get: () => Effect.die("Recall service is not used by this test"),
    submit: () => Effect.die("Recall service is not used by this test"),
  }),
  unusedPracticeRepositoryLayer,
);
