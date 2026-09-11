import assert from "node:assert/strict";
import { test } from "node:test";
import { Effect, Schema } from "effect";
import {
  CreateArtifactInput,
  gradeAttempt,
  type Artifact,
  type ArtifactAttempt,
} from "../src/domain/artifacts/artifact.ts";

export const quiz = {
  kind: "quiz",
  id: "fixture",
  title: "Fixture",
  questions: [
    {
      type: "multiple-choice",
      id: "q1",
      prompt: "Choose A",
      options: [
        { id: "a", text: "A" },
        { id: "b", text: "B" },
      ],
      correctOptionId: "a",
      explanation: "A is correct",
    },
    { type: "true-false", id: "q2", prompt: "True?", correctAnswer: true, explanation: "Yes" },
  ],
} as const satisfies Artifact;
export const answers = [
  { questionType: "multiple-choice", questionId: "q1", selectedOptionId: "a" },
  { questionType: "true-false", questionId: "q2", answer: true },
] as const;
const attempt = (values: readonly unknown[]) =>
  ({
    artifactKind: "quiz",
    artifactId: quiz.id,
    id: "attempt",
    status: "ungraded",
    answers: values,
  }) as ArtifactAttempt;

for (const [name, values] of Object.entries({
  empty: [],
  partial: [answers[0]],
  duplicate: [answers[0], answers[0], answers[0]],
  unknownQuestion: [answers[0], { ...answers[1], questionId: "missing" }],
  unknownOption: [{ ...answers[0], selectedOptionId: "missing" }, answers[1]],
  wrongType: [{ ...answers[1], questionId: "q1" }, answers[1]],
}))
  test(`reject ${name} submission`, async () => {
    await assert.rejects(Effect.runPromise(gradeAttempt(quiz, attempt(values))));
  });

test("complete quiz has full denominator", async () => {
  const result = await Effect.runPromise(gradeAttempt(quiz, attempt(answers)));
  assert.equal(result.status, "graded");
  if (result.status === "graded") {
    assert.equal(result.score, 2);
    assert.equal(result.maxScore, 2);
  }
});

for (const [name, input] of Object.entries({
  empty: { ...quiz, questions: [] },
  duplicate: { ...quiz, questions: [quiz.questions[0], quiz.questions[0]] },
  missingSolution: { ...quiz, questions: [{ ...quiz.questions[0], correctOptionId: "missing" }] },
  oneOption: {
    ...quiz,
    questions: [{ ...quiz.questions[0], options: [quiz.questions[0].options[0]] }],
  },
  duplicateOption: {
    ...quiz,
    questions: [
      {
        ...quiz.questions[0],
        options: [quiz.questions[0].options[0], quiz.questions[0].options[0]],
      },
    ],
  },
  blankPrompt: { ...quiz, questions: [{ ...quiz.questions[1], prompt: "  " }] },
  negativeScore: {
    kind: "test",
    title: "Test",
    questions: [
      { type: "short-answer", id: "q", prompt: "Answer", expectedAnswer: "yes", maxScore: -1 },
    ],
  },
}))
  test(`reject ${name} artifact`, () => {
    assert.throws(() => Schema.decodeUnknownSync(CreateArtifactInput)(input));
  });

test("mixed test grading uses all question weights and preserves literal short-answer behavior", async () => {
  const artifact = {
    ...quiz,
    kind: "test",
    questions: [
      ...quiz.questions,
      { type: "short-answer", id: "q3", prompt: "Say yes", expectedAnswer: "yes", maxScore: 3 },
    ],
  } as const;
  const result = await Effect.runPromise(
    gradeAttempt(artifact, {
      ...attempt([]),
      artifactKind: "test",
      answers: [...answers, { questionType: "short-answer", questionId: "q3", answer: " YES " }],
    }),
  );
  assert.equal(result.status, "graded");
  if (result.status === "graded") {
    assert.equal(result.score, 5);
    assert.equal(result.maxScore, 5);
  }
  await assert.rejects(
    Effect.runPromise(
      gradeAttempt(artifact, {
        ...attempt([]),
        artifactKind: "test",
        answers: [...answers, { questionType: "short-answer", questionId: "q3", answer: "  " }],
      }),
    ),
  );
});
