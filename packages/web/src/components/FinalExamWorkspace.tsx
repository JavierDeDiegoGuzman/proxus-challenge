import { useEffect, useState } from "react";
import type { FinalExamPreview, FinalExamPublic, FinalExamResult } from "@proxus/shared";
import { apiClientConfig } from "../api-client/config.ts";
const call = async <T,>(path: string, body?: unknown) => {
  const r = await fetch(
    `${apiClientConfig.apiUrl}${path}`,
    body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const v = await r.json();
  if (!r.ok) throw new Error(v.message ?? "No se pudo completar el examen.");
  return v as T;
};
const Button = ({ children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button
    {...p}
    className={`rounded-full bg-sky-400 px-5 py-2 font-semibold text-slate-950 disabled:opacity-50 ${p.className ?? ""}`}
  >
    {children}
  </button>
);
export function FinalExamWorkspace({ onClose }: { onClose: () => void }) {
  const [preview, setPreview] = useState<FinalExamPreview | null>(null),
    [exam, setExam] = useState<FinalExamPublic | null>(null),
    [result, setResult] = useState<FinalExamResult | null>(null),
    [pos, setPos] = useState(0),
    [error, setError] = useState("");
  const load = () =>
    call<FinalExamPreview>("/api/practice/final-exam")
      .then((p) => {
        setPreview(p);
        setExam(p.activeExam);
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  const shell = (body: React.ReactNode) => (
    <main className="final-exam-workspace overflow-y-auto p-8">{body}</main>
  );
  if (error) return shell(<p role="alert">{error}</p>);
  if (!preview) return shell("Cargando examen…");
  if (!exam)
    return shell(
      <>
        <Button onClick={onClose}>Volver</Button>
        <h1 className="mt-5 text-2xl font-bold text-amber-950">Examen final</h1>
        {preview.materials.length === 0 ? (
          <p className="mt-3">Sube un PDF para preparar tu primer examen.</p>
        ) : preview.pendingMaterials.length > 0 ? (
          <p className="mt-3">
            Faltan preguntas test para: {preview.pendingMaterials.map((x) => x.title).join(", ")}.
            Prepáralas desde Repasa.
          </p>
        ) : (
          <>
            <p className="mt-3">Incluye: {preview.materials.map((x) => x.title).join(", ")}.</p>
            <p className="mt-2">
              {preview.questionCount} preguntas. Acierto +1, error −1 y blanco 0.
            </p>
            <Button
              className="mt-4 final-exam-action"
              onClick={() =>
                call<FinalExamPublic>("/api/practice/final-exam", {
                  requestId: crypto.randomUUID(),
                })
                  .then(setExam)
                  .catch((e) => setError(e.message))
              }
            >
              Comenzar examen
            </Button>
          </>
        )}
      </>,
    );
  if (result)
    return shell(
      <>
        <h1 className="text-2xl font-bold text-amber-950">Examen finalizado</h1>
        <section className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-slate-950">
          <p>
            <strong>Con dudosas</strong> → {result.exam.comparison?.withDoubtfulAnswers.netPoints}{" "}
            puntos · {result.exam.comparison?.withDoubtfulAnswers.grade.toFixed(1)}/10
          </p>
          <p className="mt-2">
            <strong>Sin dudosas</strong> → {result.exam.comparison?.ifDoubtfulWereBlank.netPoints}{" "}
            puntos · {result.exam.comparison?.ifDoubtfulWereBlank.grade.toFixed(1)}/10
          </p>
        </section>
        {result.exam.questions.map((q, i) => {
          const a = result.exam.answers.find((a) => a.questionId === q.id)!;
          const s = result.solutions.find((s) => s.questionId === q.id)!;
          const ok = a.selectedOptionId === s.correctOptionId;
          return (
            <section
              className={`mt-4 rounded-xl border p-4 ${ok ? "border-emerald-700 bg-emerald-950/30" : "border-red-800 bg-red-950/30"}`}
              key={q.id}
            >
              <strong>
                {i + 1}. {q.prompt}
              </strong>
              <p className="mt-2">
                {ok ? "Correcta" : "Incorrecta"} · Respuesta correcta:{" "}
                {q.options.find((o) => o.id === s.correctOptionId)?.text}
              </p>
              <p className="mt-1">{s.explanation}</p>
            </section>
          );
        })}
        <Button
          className="mt-5 final-exam-action"
          onClick={() => {
            setExam(null);
            setResult(null);
            load();
          }}
        >
          Crear otro examen
        </Button>
      </>,
    );
  const q = exam.questions[pos]!,
    a = exam.answers.find((x) => x.questionId === q.id)!;
  const save = (selected: string | null, doubtful = a.doubtful) =>
    call<FinalExamPublic>(`/api/practice/final-exam/${exam.id}/answers`, {
      requestId: crypto.randomUUID(),
      questionId: q.id,
      selectedOptionId: selected,
      doubtful,
      expectedRevision: exam.revision,
    })
      .then(setExam)
      .catch((e) => setError(e.message));
  const answered = exam.answers.filter((x) => x.selectedOptionId !== null).length;
  return shell(
    <article className="rounded-2xl border border-slate-700 bg-slate-950/60 p-5">
      <h1 className="font-semibold text-2xl">Examen final</h1>
      <p className="mt-2 text-sky-300">
        Pregunta {pos + 1} de {exam.questions.length} · {answered} respondidas ·{" "}
        {exam.questions.length - answered} en blanco ·{" "}
        {exam.answers.filter((x) => x.doubtful).length} dudosas
      </p>
      <div className="mt-4 flex justify-between">
        <Button disabled={pos === 0} onClick={() => setPos(pos - 1)}>
          Anterior
        </Button>
        <label className="flex items-center gap-2 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-slate-950">
          <input
            type="checkbox"
            checked={a.doubtful}
            onChange={(e) => save(a.selectedOptionId, e.target.checked)}
          />
          <b>?</b> Dudosa
        </label>
      </div>
      <h2 className="mt-5 text-xl font-semibold">{q.prompt}</h2>
      <div className="mt-4 grid gap-2">
        {q.options.map((o) => (
          <label
            className="flex cursor-pointer gap-3 rounded-xl border border-slate-700 p-3 hover:border-sky-400"
            key={o.id}
          >
            <input
              type="radio"
              name={q.id}
              checked={a.selectedOptionId === o.id}
              onChange={() => save(o.id)}
            />
            <span>{o.text}</span>
          </label>
        ))}
      </div>
      <div className="mt-4 flex gap-3">
        {pos < exam.questions.length - 1 ? (
          <Button onClick={() => setPos(pos + 1)}>Siguiente</Button>
        ) : (
          <Button
            className="final-exam-action"
            onClick={() =>
              call<FinalExamResult>(`/api/practice/final-exam/${exam.id}/finish`, {
                requestId: crypto.randomUUID(),
                expectedRevision: exam.revision,
              })
                .then(setResult)
                .catch((e) => setError(e.message))
            }
          >
            Finalizar examen
          </Button>
        )}
      </div>
    </article>,
  );
}
