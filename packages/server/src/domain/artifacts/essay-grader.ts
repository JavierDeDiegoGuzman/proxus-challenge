import { Context, Effect, Layer, Schema } from "effect";
import { LanguageModel } from "effect/unstable/ai";
import { type EssayArtifact, type EssayAnswer, type EssayCorrection } from "./artifact.ts";

const GradingResponse = Schema.Struct({
  score: Schema.Number,
  feedback: Schema.String,
  improvement: Schema.String
});

export interface EssayGraderService {
  readonly gradeEssay: (
    artifact: EssayArtifact,
    answers: readonly EssayAnswer[]
  ) => Effect.Effect<readonly EssayCorrection[], never>;
}

export const EssayGraderService = Context.Service<EssayGraderService>(
  "@proxus/server/artifacts/EssayGraderService"
);

const fallbackCorrection: EssayCorrection = {
  questionId: "",
  score: 0,
  feedback: "AI grading failed.",
  improvement: "Please try submitting again."
};

export const EssayGraderServiceLive = Layer.effect(
  EssayGraderService,
  Effect.gen(function* () {
    const model = yield* LanguageModel.LanguageModel;

    const gradeSingleAnswer = (
      prompt: string,
      answer: string
    ): Effect.Effect<EssayCorrection, never> =>
      Effect.gen(function* () {
        const userMessage = `You are an academic grader. Always respond with valid JSON only, no markdown, no code blocks.

Grade this answer on a scale from 0 to 1.
Question: ${prompt}
Student's answer: ${answer}

Respond ONLY with this JSON format: {"score": <number 0-1>, "feedback": "<evaluation>", "improvement": "<how to improve>"}
Grade based on content quality, not length.`;

        const response = yield* model.generateText({
          prompt: userMessage,
          toolChoice: "none"
        });

        const text = response.text;
        if (text.length === 0) {
          return fallbackCorrection;
        }

        const cleaned = text.replace(/```json\s*/g, "").replace(/```/g, "").trim();
        const parsed = JSON.parse(cleaned);
        const decoded = Schema.decodeUnknownSync(GradingResponse)(parsed);

        return {
          questionId: "",
          score: Math.max(0, Math.min(1, decoded.score)),
          feedback: decoded.feedback,
          improvement: decoded.improvement
        };
      }).pipe(
        Effect.catchCause(() => Effect.succeed(fallbackCorrection))
      );

    const gradeEssay = (
      artifact: EssayArtifact,
      answers: readonly EssayAnswer[]
    ): Effect.Effect<readonly EssayCorrection[], never> =>
      Effect.gen(function* () {
        const corrections: EssayCorrection[] = [];

        for (const question of artifact.questions) {
          const answer = answers.find((a) => a.questionId === question.id);
          const answerText = answer?.answer ?? "";

          const correction = yield* gradeSingleAnswer(question.prompt, answerText);
          corrections.push({ ...correction, questionId: question.id });
        }

        return corrections;
      });

    return { gradeEssay };
  })
);
