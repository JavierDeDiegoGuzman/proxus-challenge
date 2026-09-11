import { useEffect, useState } from "react";
import { apiClientConfig } from "../api-client/config.ts";
import { phaseById } from "../domain/phases.ts";

type Activity = { day: string; timeZone: string; activeSeconds: number };
type Summary = Activity & {
  completedBatches: number;
  completedExams: number;
  socraticMessages: number;
  openAnswers: number;
  recallAttempts: number;
};
const time = (seconds: number) =>
  seconds < 60
    ? "menos de 1 min"
    : `${Math.floor(seconds / 3600) ? `${Math.floor(seconds / 3600)} h ` : ""}${Math.floor((seconds % 3600) / 60)} min`;

export function DailyClosePanel({
  topicId,
  phase,
  activity,
  openFromHeader,
  onHeaderOpenHandled,
  onDismiss,
}: {
  topicId: string;
  phase: number;
  activity: Activity;
  onDismiss: () => void;
  onResume: (phase: number) => void;
  openFromHeader: boolean;
  onHeaderOpenHandled: () => void;
}) {
  const [open, setOpen] = useState(false),
    [note, setNote] = useState(""),
    [next, setNext] = useState(`Continuar ${phaseById(phase).name}`),
    [signal, setSignal] = useState(""),
    [date, setDate] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [summary, setSummary] = useState<Summary | null>(null),
    [saveRequestId, setSaveRequestId] = useState<string | null>(null);
  useEffect(() => {
    if (openFromHeader) {
      setOpen(true);
      setSummary(null);
      setSaveRequestId(null);
      onHeaderOpenHandled();
    }
  }, [openFromHeader, onHeaderOpenHandled]);
  const save = async () => {
    const requestId = saveRequestId ?? crypto.randomUUID();
    setSaveRequestId(requestId);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `${apiClientConfig.apiUrl}/api/daily-close/topics/${topicId}/daily-close`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            requestId,
            note: note.trim() || null,
            nextStep: next.trim(),
            phase,
            signal: signal.trim() || null,
            date: date || null,
            activity,
          }),
        },
      );
      if (!response.ok) throw new Error();
      const state = (await response.json()) as {
        last: { summary?: Summary | null } | null;
      };
      setSummary(state.last?.summary ?? null);
    } catch {
      setError("No se ha guardado. Puedes reintentar sin perder lo escrito.");
    } finally {
      setBusy(false);
    }
  };
  if (!open) return null;
  if (summary) {
    const metrics = [
      summary.activeSeconds > 0
        ? `${time(summary.activeSeconds)}|Tiempo de estudio activo aproximado`
        : null,
      summary.completedBatches
        ? `${summary.completedBatches} ${summary.completedBatches === 1 ? "tanda test completada" : "tandas test completadas"}`
        : null,
      summary.completedExams
        ? `${summary.completedExams} ${summary.completedExams === 1 ? "examen final completado" : "exámenes finales completados"}`
        : null,
      summary.socraticMessages
        ? `${summary.socraticMessages} ${summary.socraticMessages === 1 ? "intervención en Sócrates" : "intervenciones en Sócrates"}`
        : null,
      summary.openAnswers
        ? `${summary.openAnswers} ${summary.openAnswers === 1 ? "respuesta abierta evaluada" : "respuestas abiertas evaluadas"}`
        : null,
      summary.recallAttempts
        ? `${summary.recallAttempts} ${summary.recallAttempts === 1 ? "reconstrucción enviada" : "reconstrucciones enviadas"}`
        : null,
    ].filter((metric): metric is string => metric !== null);
    return (
      <div className="fixed inset-0 z-[60] grid place-items-center bg-slate-950/30 p-4">
        <section
          aria-labelledby="daily-summary-title"
          className="w-full max-w-lg rounded-3xl bg-slate-900 p-5 shadow-2xl max-sm:p-4"
        >
          <p className="font-bold text-violet-300 text-xs uppercase">Cierre de sesión</p>
          <div className="mt-1 flex items-center gap-3">
            <span className="grid size-8 place-items-center rounded-full bg-emerald-100 text-emerald-700">
              ✓
            </span>
            <h2 id="daily-summary-title" className="text-2xl font-bold">
              Hoy has avanzado
            </h2>
          </div>
          <p className="mt-1 text-slate-400">Tu sesión ha quedado guardada.</p>
          {metrics.length ? (
            <ul className="mt-3 grid gap-2">
              {metrics.map((metric) => (
                <li
                  className="rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2 text-slate-200"
                  key={metric}
                >
                  {metric.includes("|") ? (
                    <>
                      <span className="font-bold">{metric.split("|")[0]}</span>
                      <span className="mt-1 block text-sm">{metric.split("|")[1]}</span>
                    </>
                  ) : (
                    <>
                      <span className="mr-2 text-emerald-600">✓</span>
                      <span className="font-bold">{metric.match(/^\d+/)?.[0]}</span>
                      {metric.replace(/^\d+/, "")}
                    </>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-slate-300">Tu nota para la próxima vez está guardada.</p>
          )}
          <p className="mt-3 text-sm text-slate-400">
            El trabajo de hoy ya está hecho. Ahora toca descansar.
          </p>
          <button
            autoFocus
            className="mt-3 rounded-lg bg-violet-500 px-4 py-2 font-semibold text-white"
            type="button"
            onClick={() => {
              setSummary(null);
              setOpen(false);
              onDismiss();
            }}
          >
            Listo
          </button>
        </section>
      </div>
    );
  }
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-slate-950/30 p-4">
      <section className="w-full max-w-lg rounded-3xl bg-slate-900 p-6 shadow-2xl">
        <p className="font-bold text-violet-300 text-xs uppercase">Cierre de sesión</p>
        <h2 className="mt-1 text-2xl font-bold">Terminar por hoy</h2>
        <label className="mt-4 block text-sm font-semibold">
          ¿Qué quieres dejar apuntado para la próxima vez?
        </label>
        <textarea
          className="mt-2 w-full rounded-xl border border-slate-600 bg-slate-950 p-3"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <label className="mt-4 block text-sm font-semibold">Próximo paso</label>
        <input
          className="mt-2 w-full rounded-xl border border-slate-600 bg-slate-950 p-3"
          value={next}
          onChange={(event) => setNext(event.target.value)}
        />
        <div className="mt-3 grid grid-cols-2 gap-3">
          <input
            className="rounded-xl border border-slate-600 bg-slate-950 p-3"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
          <input
            className="rounded-xl border border-slate-600 bg-slate-950 p-3"
            placeholder="p. ej. Después de merendar"
            value={signal}
            onChange={(event) => setSignal(event.target.value)}
          />
        </div>
        {error && <p className="mt-3 text-red-200">{error}</p>}
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            disabled={busy || !next.trim()}
            className="rounded-lg bg-violet-500 px-4 py-2 font-semibold text-white disabled:opacity-50"
            onClick={() => void save()}
          >
            {busy ? "Guardando…" : "Guardar y terminar"}
          </button>
          <button
            className="rounded-lg border border-slate-600 px-4 py-2"
            onClick={() => {
              setOpen(false);
              onDismiss();
            }}
          >
            Seguir estudiando
          </button>
        </div>
      </section>
    </div>
  );
}
