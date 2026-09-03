import { useAtomSet } from "@effect/atom-react";
import type { EssayArtifact, EssayCorrection, EssayQuestion, GradedEssayAttempt, SubmitEssayAttemptInput } from "@proxus/shared";
import { useState } from "react";
import { submitEssayAttemptAction } from "../domain/artifacts/atoms.ts";

type Answers = Record<string, string>;

interface EssayWorkspaceProps {
  readonly artifact: EssayArtifact;
}

export function EssayWorkspace({ artifact }: EssayWorkspaceProps) {
  const [answers, setAnswers] = useState<Answers>({});
  const [attempt, setAttempt] = useState<GradedEssayAttempt | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitAttempt = useAtomSet(submitEssayAttemptAction, { mode: "promise" });

  const unansweredQuestions = artifact.questions.filter((q) => (answers[q.id] ?? "").trim().length === 0);

  const setAnswer = (questionId: string, value: string) => {
    setAnswers((current: Answers) => ({ ...current, [questionId]: value }));
  };

  const submit = async () => {
    if (unansweredQuestions.length > 0 || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setError(undefined);

    try {
      const payload = buildSubmitInput(artifact, answers);
      const result = await submitAttempt(payload);
      setAttempt(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setIsSubmitting(false);
    }
  };

  const retry = () => {
    setAnswers({});
    setAttempt(null);
    setError(undefined);
  };

  return (
    <article className="mx-auto max-w-4xl">
      <header className="mb-5 rounded-3xl border border-slate-800 bg-slate-900 p-6">
        <p className="mb-2 font-bold text-sky-400 text-xs uppercase tracking-widest">essay</p>
        <h2 className="font-bold text-3xl text-slate-100">{artifact.title}</h2>
        <p className="mt-2 text-slate-400">Answer every question, submit, and review your AI-graded corrections.</p>
      </header>

      <div className="grid gap-4">
        {artifact.questions.map((q: EssayQuestion, index: number) => (
          <EssayQuestionCard
            key={q.id}
            index={index}
            question={q}
            value={answers[q.id] ?? ""}
            correction={attempt?.status === "graded" ? attempt.corrections.find((item) => item.questionId === q.id) : undefined}
            disabled={attempt !== null}
            onChange={(value) => setAnswer(q.id, value)}
          />
        ))}
      </div>

      {error !== undefined && <p className="mt-4 rounded-2xl border border-red-900 bg-red-950/50 p-4 text-red-100">{error}</p>}

      {attempt?.status === "graded" && (
        <section className="mt-6 rounded-3xl border border-emerald-900 bg-emerald-950/30 p-5">
          <p className="font-bold text-emerald-200 text-xl">Score: {attempt.score} / {attempt.maxScore}</p>
          <p className="mt-1 text-emerald-100/80">{attempt.summary}</p>
        </section>
      )}

      <footer className="sticky bottom-0 mt-6 rounded-3xl border border-slate-800 bg-slate-950/95 p-4 backdrop-blur">
        {attempt === null
          ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-slate-400 text-sm">
                  {unansweredQuestions.length === 0
                    ? "Ready to submit."
                    : `${unansweredQuestions.length} question${unansweredQuestions.length === 1 ? "" : "s"} unanswered.`}
                </p>
                <button
                  className="rounded-full bg-sky-400 px-5 py-2 font-semibold text-slate-950 hover:bg-sky-300 disabled:cursor-not-allowed disabled:opacity-50"
                  type="button"
                  disabled={unansweredQuestions.length > 0 || isSubmitting}
                  onClick={submit}
                >
                  {isSubmitting ? "Submitting…" : "Submit essay"}
                </button>
              </div>
            )
          : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="font-semibold text-emerald-200">Attempt graded.</p>
                <button
                  className="rounded-full border border-slate-700 px-5 py-2 text-slate-200 hover:border-sky-400"
                  type="button"
                  onClick={retry}
                >
                  Try again
                </button>
              </div>
            )}
      </footer>
    </article>
  );
}

function EssayQuestionCard({
  index,
  question,
  value,
  correction,
  disabled,
  onChange
}: {
  readonly index: number;
  readonly question: EssayQuestion;
  readonly value: string;
  readonly correction: EssayCorrection | undefined;
  readonly disabled: boolean;
  readonly onChange: (value: string) => void;
}) {
  return (
    <section className="rounded-3xl border border-slate-800 bg-slate-900 p-5">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <p className="mb-2 text-slate-400 text-sm">Question {index + 1}</p>
          <h3 className="font-semibold text-lg text-slate-100">{question.prompt}</h3>
        </div>
        {correction !== undefined && (
          <span className="rounded-full bg-sky-950 px-3 py-1 font-semibold text-sky-200 text-sm">
            {correction.score}/1
          </span>
        )}
      </div>

      <textarea
        className="min-h-[100px] w-full rounded-2xl border border-slate-700 bg-slate-950 p-3 text-slate-100 outline-none focus:border-sky-400 disabled:opacity-70"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
        placeholder="Write your answer here… (around 4 lines)"
      />

      {correction !== undefined && (
        <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm">
          <p className="text-slate-300">Score: {correction.score}/1</p>
          <p className="mt-2 text-slate-400"><strong>Feedback:</strong> {correction.feedback}</p>
          <p className="mt-1 text-slate-400"><strong>How to improve:</strong> {correction.improvement}</p>
        </div>
      )}
    </section>
  );
}

function buildSubmitInput(artifact: EssayArtifact, answers: Answers): SubmitEssayAttemptInput {
  return {
    artifactKind: "essay",
    artifactId: artifact.id,
    answers: artifact.questions.map((q: EssayQuestion) => ({
      questionId: q.id,
      answer: answers[q.id] ?? ""
    }))
  };
}
