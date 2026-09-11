import { useAtomSet, useAtomValue } from "@effect/atom-react";
import {
  PracticeBatchAnswerResponse as PracticeBatchAnswerResponseSchema,
  PracticeBatchState as PracticeBatchStateSchema,
  type StudyState,
  type StudyTopic,
  type TopicPractice,
} from "@proxus/shared";
import { useEffect, useRef, useState, type ReactNode } from "react";
import * as AsyncResult from "effect/unstable/reactivity/AsyncResult";
import { topicQuery } from "../domain/topics/atoms.ts";
import { generatePracticeQuestionsAction, practiceQuery } from "../domain/practice/atoms.ts";
import { apiClientConfig } from "../api-client/config.ts";
import { generateStudyAction, studyQuery, submitStudyAnswerAction } from "../domain/study/atoms.ts";
import { ExplainBoard } from "./ExplainBoard.tsx";
import { PhaseInfo } from "./PhaseInfo.tsx";

function errorMessage(cause: unknown) {
  if (cause instanceof Error && cause.message.length > 0) return cause.message;
  if (typeof cause === "object" && cause !== null) {
    const value = cause as {
      readonly message?: unknown;
      readonly error?: { readonly message?: unknown };
    };
    if (typeof value.message === "string") return value.message;
    if (typeof value.error?.message === "string") return value.error.message;
  }
  return "No se ha podido completar la operación. Puedes reintentar sin perder el progreso.";
}

/** The server can close a failed response before it has a JSON body. Never expose JSON parser errors to students. */
async function readApiBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.trim() === "")
    return {
      message:
        "El servidor no pudo completar la operación. Conserva tu trabajo y vuelve a intentarlo.",
    };
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return {
      message:
        "El servidor devolvió una respuesta incompleta. Conserva tu trabajo y vuelve a intentarlo.",
    };
  }
}

type PracticeBatchState = typeof PracticeBatchStateSchema.Type;
type PracticeBatchAnswerResponse = typeof PracticeBatchAnswerResponseSchema.Type;

/**
 * A block title is the single concept selected during guided-reading generation.
 * Highlight at most its first in-text occurrence, never whole sentences or
 * arbitrary keywords inferred in the browser.
 */
function StudySummaryContent({
  content,
  concept,
  className = "mt-4",
}: {
  readonly content: string;
  readonly concept: string;
  readonly className?: string;
}) {
  const normalizedConcept = concept.trim();
  const words = normalizedConcept.split(/\s+/);
  const start =
    normalizedConcept.length >= 3 && normalizedConcept.length <= 56 && words.length <= 6
      ? content.toLocaleLowerCase().indexOf(normalizedConcept.toLocaleLowerCase())
      : -1;
  if (start < 0)
    return <p className={`${className} whitespace-pre-line leading-7 text-slate-200`}>{content}</p>;
  const end = start + normalizedConcept.length;
  return (
    <p className={`${className} whitespace-pre-line leading-7 text-slate-200`}>
      {content.slice(0, start)}
      <mark className="rounded bg-sky-400/10 px-1 font-semibold text-sky-100">
        {content.slice(start, end)}
      </mark>
      {content.slice(end)}
    </p>
  );
}

export function TopicWorkspace({
  topicId,
  phase,
  onClose,
  actions,
}: {
  readonly topicId: string;
  readonly phase: number;
  readonly onClose: () => void;
  readonly actions: ReactNode;
}) {
  const topic = useAtomValue(topicQuery(topicId));
  return (
    <main
      className={
        phase === 3
          ? "flex h-screen min-w-0 flex-col overflow-hidden border-slate-800 border-r bg-slate-950/60 [&>section]:!mt-0 [&>section]:!rounded-none [&>section]:!border-0 [&>section]:!bg-transparent [&>section]:!p-8 max-md:h-auto max-md:border-r-0 max-md:border-b"
          : "proxus-scroll h-screen min-w-0 overflow-y-auto border-slate-800 border-r bg-slate-950/60 [&>section]:!mt-0 [&>section]:!rounded-none [&>section]:!border-0 [&>section]:!bg-transparent [&>section]:!p-8 max-md:h-auto max-md:border-r-0 max-md:border-b"
      }
    >
      {actions}
      <div className={phase === 3 ? "min-h-0 flex-1" : undefined}>
        {AsyncResult.matchWithError(topic, {
          onInitial: () => <p className="text-slate-400">Cargando tema…</p>,
          onError: () => <MissingTopic onClose={onClose} />,
          onDefect: () => <MissingTopic onClose={onClose} />,
          onSuccess: ({ value }) => <TopicDetail topic={value} phase={phase} onClose={onClose} />,
        })}
      </div>
    </main>
  );
}

function MissingTopic({ onClose }: { readonly onClose: () => void }) {
  useEffect(() => {
    onClose();
  }, [onClose]);
  return <p className="p-8 text-slate-400">El tema ya no está disponible.</p>;
}

function TopicDetail({
  topic,
  phase: selectedPhase,
  onClose,
}: {
  readonly topic: StudyTopic;
  readonly phase: number;
  readonly onClose: () => void;
}) {
  return (
    <>
      {selectedPhase === 1 ? (
        <StudyPhase topic={topic} />
      ) : selectedPhase === 2 ? (
        <RecallPhase topic={topic} />
      ) : selectedPhase === 3 ? (
        <ExplainBoard topic={topic} onClose={onClose} />
      ) : selectedPhase === 4 ? (
        <PracticePhase topic={topic} onFinish={onClose} />
      ) : null}
    </>
  );
}

function RecallPhase({ topic }: { readonly topic: StudyTopic }) {
  const [study, setStudy] = useState<StudyState | null>(null);
  const [recall, setRecall] = useState<any>(null);
  const [index, setIndex] = useState(0);
  const [stage, setStage] = useState<"reading" | "recalling" | "feedback">("reading");
  const [answer, setAnswer] = useState("");
  const [assisted, setAssisted] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const submitRef = useRef<() => void>(() => {});
  const call = async (path: string, body?: unknown) => {
    const response = await fetch(
      `${apiClientConfig.apiUrl}${path}`,
      body === undefined
        ? {}
        : {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          },
    );
    const value = await response.json();
    if (!response.ok) throw new Error(value.message ?? "No se pudo completar la operación.");
    return value;
  };
  useEffect(() => {
    void Promise.all([
      call(`/api/study/topics/${topic.id}/study`),
      call(`/api/recall/topics/${topic.id}/recall`),
    ])
      .then(([nextStudy, nextRecall]) => {
        setStudy(nextStudy);
        setRecall(nextRecall);
      })
      .catch((cause) => setError(String(cause)));
  }, [topic.id]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        event.key === "Enter" &&
        !event.shiftKey &&
        !event.isComposing &&
        document.activeElement instanceof HTMLTextAreaElement
      ) {
        event.preventDefault();
        submitRef.current();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, []);
  if (study === null)
    return (
      <section className="min-h-full px-8 py-10">
        <PhaseInfo
          label="Fase 2"
          tone="indigo"
          description="Lee el bloque y trata de reconstruir sus ideas con tus propias palabras. El apoyo solo aparece si decides volver a leer."
        />
        <h3 className="mt-1 font-semibold text-2xl">Recordar sin mirar</h3>
        <p className="mt-4 text-slate-400">Preparando bloques para recordar…</p>
        {error && <p className="mt-3 text-red-200">{error}</p>}
      </section>
    );
  const block = study.blocks[index];
  if (!block)
    return (
      <section className="min-h-full px-8 py-10">
        <PhaseInfo
          label="Fase 2"
          tone="indigo"
          description="Lee el bloque y trata de reconstruir sus ideas con tus propias palabras. El apoyo solo aparece si decides volver a leer."
        />
        <h3 className="mt-1 font-semibold text-2xl">Recordar sin mirar</h3>
        <h4 className="mt-5 font-semibold text-xl">Aún no hay bloques disponibles</h4>
        <p className="mt-2 text-slate-300">
          Genera primero la lectura guiada; no necesitas completarla para volver aquí.
        </p>
      </section>
    );
  // Previous feedback is private to the completed attempt. Do not leave it beside a new answer.
  const attempt =
    stage === "feedback"
      ? recall?.attempts.filter((item: any) => item.blockId === block.id).at(-1)
      : undefined;
  const submit = async (improvement = false) => {
    if (!answer.trim() || busyRef.current || stage === "feedback") return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await call(`/api/recall/topics/${topic.id}/recall/answers`, {
        requestId: crypto.randomUUID(),
        blockId: block.id,
        blockVersion: 1,
        answer,
        assisted,
        improvement,
        expectedRevision: recall.revision,
      });
      setRecall(result.recall);
      setStage("feedback");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  submitRef.current = () => {
    void submit();
  };
  return (
    <section className="min-h-full px-8 py-10">
      <PhaseInfo
        label={`Fase 2 · Bloque ${index + 1} de ${study.blocks.length}`}
        tone="indigo"
        description="Lee el bloque y trata de reconstruir sus ideas con tus propias palabras. El apoyo solo aparece si decides volver a leer."
      />
      <h3 className="mt-1 font-semibold text-2xl">Recordar sin mirar</h3>
      {error && (
        <p className="mt-3 text-red-200" role="alert">
          {error}
        </p>
      )}
      {stage === "reading" ? (
        <>
          <h4 className="mt-5 font-semibold text-xl">{block.title}</h4>
          <StudySummaryContent className="mt-3" content={block.content} concept={block.title} />
          <button
            className="mt-5 rounded-full bg-indigo-300 px-5 py-2 font-semibold text-slate-950"
            type="button"
            onClick={() => setStage("recalling")}
          >
            Estoy listo
          </button>
        </>
      ) : (
        <>
          <h4 className="mt-5 font-semibold text-xl">{block.title}</h4>
          <p className="mt-2 text-slate-300">Escribe las ideas importantes con tus palabras.</p>
          <textarea
            className="mt-3 min-h-40 w-full rounded-xl border border-slate-600 bg-slate-950 p-3"
            value={answer}
            disabled={stage === "feedback"}
            onChange={(event) => setAnswer(event.target.value)}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className="rounded-full bg-indigo-300 px-5 py-2 font-semibold text-slate-950 disabled:opacity-50"
              type="button"
              disabled={!answer.trim() || busy || stage === "feedback"}
              onClick={() => void submit()}
            >
              {" "}
              {busy ? "Comprobando…" : "Comprobar respuesta"}
            </button>
            <button
              className="rounded-full border border-slate-600 px-4 py-2"
              type="button"
              onClick={() => {
                setAnswer("");
                setAssisted(true);
                setStage("reading");
              }}
            >
              Volver a leer y descartar borrador
            </button>
          </div>
          {attempt && (
            <div className="mt-4 rounded-xl border border-slate-600 p-4">
              <strong>
                {attempt.feedback.status === "not-evaluable"
                  ? "No he podido comprobar esta parte"
                  : "Feedback"}
              </strong>
              <p className="mt-2">{attempt.feedback.summary}</p>
              {attempt.feedback.remembered.length > 0 && (
                <p className="mt-2 text-emerald-200">
                  ✓ Bien recordado: {attempt.feedback.remembered.join(" · ")}
                </p>
              )}
              {attempt.feedback.missing.length > 0 && (
                <p className="mt-2 text-amber-200">
                  ○ Falta completar: {attempt.feedback.missing.join(" · ")}
                </p>
              )}
              {attempt.feedback.corrections.map((item: any) => (
                <p className="mt-2 text-red-200" key={item.claim}>
                  ! Revisar: {item.correction}
                </p>
              ))}
              <button
                className="mt-3 rounded-full border border-slate-600 px-4 py-2"
                type="button"
                onClick={() => {
                  setAnswer("");
                  setStage("recalling");
                }}
              >
                Completar lo que faltaba
              </button>
            </div>
          )}
        </>
      )}
      <div className="mt-6 flex gap-2">
        <button
          className="rounded-full border border-slate-600 px-4 py-2"
          type="button"
          disabled={index === 0}
          onClick={() => {
            setIndex(index - 1);
            setStage("reading");
            setAnswer("");
          }}
        >
          Anterior
        </button>
        <button
          className="rounded-full border border-slate-600 px-4 py-2"
          type="button"
          disabled={index === study.blocks.length - 1}
          onClick={() => {
            setIndex(index + 1);
            setStage("reading");
            setAnswer("");
          }}
        >
          Siguiente bloque
        </button>
      </div>
    </section>
  );
}

function StudyPhase({ topic }: { readonly topic: StudyTopic }) {
  const study = useAtomValue(studyQuery(topic.id));
  return (
    <section className="min-h-full px-8 py-10">
      <PhaseInfo
        label="Fase 1"
        tone="violet"
        description="Genera una lectura guiada del PDF y avanza por sus bloques a tu ritmo. Las comprobaciones breves no modifican tus repasos programados."
      />
      <h3 className="mt-1 font-semibold text-2xl text-slate-100">Estudiar</h3>
      <p className="mt-2 text-slate-300">
        Lee cada bloque a tu ritmo. Las comprobaciones son breves y no afectan a tus repasos
        programados.
      </p>
      {AsyncResult.matchWithError(study, {
        onInitial: () => <p className="mt-4 text-slate-400">Cargando lectura guiada…</p>,
        onError: (error) => (
          <p className="mt-4 text-red-200">
            No se ha podido cargar la lectura: {errorMessage(error)}
          </p>
        ),
        onDefect: (defect) => (
          <p className="mt-4 text-red-200">
            No se ha podido cargar la lectura: {errorMessage(defect)}
          </p>
        ),
        onSuccess: ({ value }) => <StudyBoard topic={topic} initial={value} />,
      })}
    </section>
  );
}

function StudyBoard({
  topic,
  initial,
}: {
  readonly topic: StudyTopic;
  readonly initial: StudyState;
}) {
  const [study, setStudy] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const generate = useAtomSet(generateStudyAction, { mode: "promise" });
  const submit = useAtomSet(submitStudyAnswerAction, { mode: "promise" });
  useEffect(() => {
    setStudy(initial);
  }, [initial]);
  const generateReading = async (regenerate = false) => {
    if (busy) return;
    const id = requestId ?? crypto.randomUUID();
    setRequestId(id);
    setBusy(true);
    setError(null);
    try {
      const result = await generate({
        topicId: topic.id,
        input: { requestId: id, regenerate },
      });
      setStudy(result.study);
      setAnswers({});
      setRequestId(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  const answer = async (questionId: string) => {
    const selectedOptionId = answers[questionId];
    if (!selectedOptionId || busy) return;
    const id = requestId ?? crypto.randomUUID();
    setRequestId(id);
    setBusy(true);
    setError(null);
    try {
      const result = await submit({
        topicId: topic.id,
        input: {
          requestId: id,
          questionId,
          selectedOptionId,
          expectedRevision: study.revision,
        },
      });
      setStudy(result.study);
      setRequestId(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  if (study.blocks.length === 0)
    return (
      <div className="mt-5 rounded-2xl border border-slate-700 bg-slate-950/60 p-5">
        <h4 className="font-semibold text-lg text-slate-100">
          Tu lectura guiada aún no está preparada
        </h4>
        <p className="mt-2 text-slate-300">
          Generaremos un resumen detallado por bloques y una comprobación sencilla tras cada parte.
        </p>
        {error && (
          <p
            className="mt-3 rounded-xl border border-red-800 bg-red-950/30 p-3 text-red-200"
            role="alert"
          >
            {error}
          </p>
        )}
        <button
          className="mt-4 rounded-full bg-violet-400 px-5 py-2 font-semibold text-slate-950 disabled:opacity-50"
          type="button"
          disabled={busy}
          onClick={() => void generateReading()}
        >
          {busy ? "Generando lectura…" : "Generar lectura guiada"}
        </button>
      </div>
    );
  return (
    <div className="mt-5 grid gap-5">
      <div className="rounded-2xl bg-slate-950/60 p-4 text-slate-300">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <strong className="text-slate-100">{study.blocks.length} bloques preparados</strong>
            <p className="mt-1 text-sm">
              {study.attempts.length} comprobación
              {study.attempts.length === 1 ? "" : "es"} respondida
              {study.attempts.length === 1 ? "" : "s"}. Puedes continuar aunque falles.
            </p>
          </div>
          <button
            className="rounded-full border border-slate-600 px-4 py-2 text-sm text-slate-100 hover:border-violet-400 disabled:opacity-50"
            type="button"
            disabled={busy}
            onClick={() => void generateReading(true)}
          >
            {busy ? "Regenerando…" : "Regenerar lectura"}
          </button>
        </div>
        <p className="mt-3 text-xs text-slate-400">
          La regeneración sustituye los bloques y comprobaciones actuales solo cuando termina
          correctamente.
        </p>
      </div>
      {error && (
        <p className="rounded-xl border border-red-800 bg-red-950/30 p-3 text-red-200" role="alert">
          {error}
        </p>
      )}
      {study.blocks.map((block, index) => {
        const attempt = study.attempts.find((item) => item.questionId === block.question.id);
        return (
          <div className="grid gap-4" key={block.id}>
            <article className="rounded-2xl border border-slate-700 bg-slate-950/60 p-5">
              <p className="font-bold text-violet-300 text-xs uppercase tracking-widest">
                Bloque {index + 1} · páginas {block.pages.join(", ")}
              </p>
              <h4 className="mt-2 font-semibold text-xl text-slate-100">{block.title}</h4>
              <StudySummaryContent content={block.content} concept={block.title} />
              <p className="mt-4 text-slate-400 text-sm">
                Fuente: {topic.sources[0]?.title} · páginas {block.pages.join(", ")}
              </p>
            </article>
            <article className="rounded-2xl border border-violet-900/70 bg-violet-950/20 p-5">
              <p className="font-bold text-violet-200 text-xs uppercase tracking-widest">
                Comprobación breve
              </p>
              <h5 className="mt-2 font-semibold text-lg text-slate-100">{block.question.prompt}</h5>
              <div className="mt-3 grid gap-2">
                {block.question.options.map((option) => (
                  <label
                    className="flex cursor-pointer gap-3 rounded-xl border border-slate-700 p-3 text-slate-100 hover:border-violet-400"
                    key={option.id}
                  >
                    <input
                      type="radio"
                      name={`study-${block.question.id}`}
                      checked={answers[block.question.id] === option.id}
                      disabled={attempt !== undefined || busy}
                      onChange={() =>
                        setAnswers((current) => ({
                          ...current,
                          [block.question.id]: option.id,
                        }))
                      }
                    />
                    <span>{option.text}</span>
                  </label>
                ))}
              </div>
              {attempt === undefined ? (
                <button
                  className="mt-4 rounded-full bg-violet-400 px-5 py-2 font-semibold text-slate-950 disabled:opacity-50"
                  type="button"
                  disabled={!answers[block.question.id] || busy}
                  onClick={() => void answer(block.question.id)}
                >
                  {busy ? "Guardando…" : "Comprobar"}
                </button>
              ) : (
                <div
                  className={`mt-4 rounded-xl border p-4 ${attempt.correct ? "border-emerald-800 bg-emerald-950/30" : "border-amber-800 bg-amber-950/20"}`}
                >
                  <strong className={attempt.correct ? "text-emerald-200" : "text-amber-200"}>
                    {attempt.correct ? "Correcto" : "Casi: revisa esta idea"}
                  </strong>
                  <p className="mt-1 text-slate-200">{attempt.explanation}</p>
                  <p className="mt-2 text-slate-400 text-sm">
                    Puedes continuar con el siguiente bloque; esta respuesta no cambia tu calendario
                    de repaso.
                  </p>
                </div>
              )}
            </article>
          </div>
        );
      })}
    </div>
  );
}

function PracticePhase({
  topic,
  onFinish,
}: {
  readonly topic: StudyTopic;
  readonly onFinish: () => void;
}) {
  const practice = useAtomValue(practiceQuery(topic.id));
  return (
    <section className="min-h-full px-8 py-10">
      <PhaseInfo
        label="Fase 4"
        tone="sky"
        description="Genera preguntas tipo test o de respuesta abierta, tantas como quieras. Cuantas más prepares, más partes del tema podrás practicar."
      />
      <h3 className="mt-1 font-semibold text-2xl text-slate-100">Practicar y repasar</h3>
      {AsyncResult.matchWithError(practice, {
        onInitial: () => <p className="mt-4 text-slate-400">Cargando tu progreso…</p>,
        onError: (error) => (
          <p className="mt-4 text-red-200">
            No se ha podido cargar la práctica: {errorMessage(error)}
          </p>
        ),
        onDefect: (defect) => (
          <p className="mt-4 text-red-200">
            No se ha podido cargar la práctica: {errorMessage(defect)}
          </p>
        ),
        onSuccess: ({ value }) => (
          <PracticeBoard topic={topic} initial={value} onFinish={onFinish} />
        ),
      })}
    </section>
  );
}

function PracticeBoard({
  topic,
  initial,
  onFinish,
}: {
  readonly topic: StudyTopic;
  readonly initial: TopicPractice;
  readonly onFinish: () => void;
}) {
  const [mode, setMode] = useState<"closed" | "open">("closed");
  if (mode === "open")
    return <OpenPracticeBoard topic={topic} onBack={() => setMode("closed")} onFinish={onFinish} />;
  return (
    <BatchPracticeBoard topic={topic} initial={initial} onMode={setMode} onFinish={onFinish} />
  );
}

function BatchPracticeBoard({
  topic,
  initial,
  onMode,
  onFinish,
}: {
  readonly topic: StudyTopic;
  readonly initial: TopicPractice;
  readonly onMode: (mode: "closed" | "open") => void;
  readonly onFinish: () => void;
}) {
  const [state, setState] = useState<PracticeBatchState | null>(null);
  const [choice, setChoice] = useState("");
  const [doubtful, setDoubtful] = useState(false);
  const [feedback, setFeedback] = useState<null | {
    readonly good: boolean;
    readonly answer: string;
  }>(null);
  // The response advances the persisted batch atomically, but the current card
  // remains on screen until the learner has read its correction.
  const [nextState, setNextState] = useState<PracticeBatchState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generateQuestions = useAtomSet(generatePracticeQuestionsAction, {
    mode: "promise",
  });

  const call = async (path: string, body?: unknown): Promise<PracticeBatchState> => {
    const response = await fetch(
      `${apiClientConfig.apiUrl}${path}`,
      body === undefined
        ? {}
        : {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          },
    );
    const value = await readApiBody(response);
    if (!response.ok) throw new Error(errorMessage(value));
    return value as PracticeBatchState;
  };
  const answerCall = async (body: unknown): Promise<PracticeBatchAnswerResponse> => {
    const response = await fetch(
      `${apiClientConfig.apiUrl}/api/practice/topics/${topic.id}/practice/batch/answers`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    const value = await readApiBody(response);
    if (!response.ok) throw new Error(errorMessage(value));
    return value as PracticeBatchAnswerResponse;
  };

  useEffect(() => {
    setState(null);
    setFeedback(null);
    setNextState(null);
    setChoice("");
    setDoubtful(false);
    setError("");
    void call(`/api/practice/topics/${topic.id}/practice/batch`)
      .then(setState)
      .catch((cause) => setError(errorMessage(cause)));
  }, [topic.id, initial.revision]);

  const start = async () => {
    if (state === null || busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await call(`/api/practice/topics/${topic.id}/practice/batch`, {
        requestId: crypto.randomUUID(),
        mode: "closed",
        expectedRevision: state.revision,
      });
      setState(next);
      setFeedback(null);
      setNextState(null);
      setChoice("");
      setDoubtful(false);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  const prepare = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await generateQuestions({
        topicId: topic.id,
        input: { requestId: crypto.randomUUID(), count: 10 },
      });
      setState(await call(`/api/practice/topics/${topic.id}/practice/batch`));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const answer = async () => {
    const question = state?.question;
    if (state === null || question == null || choice === "" || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await answerCall({
        requestId: crypto.randomUUID(),
        selectedOptionId: choice,
        doubtful,
        expectedRevision: state.revision,
      });
      const correctOption = question.options.find((option) => option.id === result.correctOptionId);
      setFeedback({
        good: result.signal === "Good",
        answer: correctOption?.text ?? "",
      });
      setNextState(result.state);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const question = state?.question ?? null;
  const empty = initial.questions.length === 0;
  const finished = state?.batch === null || state?.batch.completed === true;
  const currentBatch = state?.batch ?? null;
  const currentItem = currentBatch?.queue[currentBatch.position];
  const isReinforcement =
    currentItem !== undefined &&
    (currentBatch?.queue
      .slice(0, currentBatch.position)
      .some((item) => item.questionId === currentItem.questionId) ??
      false);

  return (
    <div className="mt-5 grid gap-4">
      <ModePicker mode="closed" onChange={onMode} />
      {error && (
        <p className="rounded-xl border border-red-800 bg-red-950/30 p-3 text-red-200" role="alert">
          {error}
        </p>
      )}
      {state === null ? (
        <p className="text-slate-400">Cargando tanda…</p>
      ) : finished ? (
        <div className="rounded-2xl border border-slate-700 bg-slate-950/60 p-5">
          <h4 className="font-semibold text-lg">
            {empty
              ? "Aún no hay preguntas disponibles"
              : state.batch
                ? "Tanda completada"
                : "Prepara una tanda"}
          </h4>
          <p className="mt-2 text-slate-300">
            {empty
              ? "Genera preguntas tipo test para practicar las ideas importantes de todo el tema en una tanda."
              : "Responderás todas las preguntas una vez. Si alguna se te resiste, volverá a aparecer más adelante para que puedas afianzarla. Cada acierto suma 1 punto, cada error resta 1 y dejar una pregunta en blanco suma 0."}
          </p>
          {state.batch?.completed &&
            state.comparisonStatus === "available" &&
            state.comparison !== null && <DoubtfulComparison comparison={state.comparison} />}
          {state.batch?.completed && state.review !== null && <BatchReview review={state.review} />}
          {state.batch?.completed &&
            (state.comparisonStatus !== "available" || state.comparison === null) && (
              <p className="mt-3 text-slate-400">
                La comparación de dudas no está disponible para esta tanda anterior, porque no se
                guardaron sus marcas. Al repetirla, se mostrarán las dos notas al terminar.
              </p>
            )}
          {empty ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void prepare()}
              className="mt-4 rounded-full bg-sky-400 px-5 py-2 font-semibold text-slate-950 disabled:opacity-50"
            >
              {busy ? "Preparando preguntas…" : "Preparar preguntas tipo test"}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void start()}
                className="mt-4 rounded-full bg-sky-400 px-5 py-2 font-semibold text-slate-950 disabled:opacity-50"
              >
                {state.batch ? "Repetir tanda" : "Iniciar tanda"}
              </button>
              <button
                type="button"
                className="ml-3 mt-4 rounded-full border border-slate-600 px-5 py-2"
                onClick={onFinish}
              >
                Terminar
              </button>
            </>
          )}
        </div>
      ) : (
        question !== null && (
          <article className="rounded-2xl border border-slate-700 bg-slate-950/60 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <p className="text-sky-300 text-sm">
                {isReinforcement
                  ? "Refuerzo extra · no cuenta para la nota final"
                  : `Pregunta ${state.uniqueCompleted + 1} de ${state.uniqueTotal}`}
                {!isReinforcement && state.reinforcementsPending > 0
                  ? ` · ${state.reinforcementsPending} refuerzo${state.reinforcementsPending === 1 ? "" : "s"} pendiente${state.reinforcementsPending === 1 ? "" : "s"}`
                  : ""}
              </p>
              <label
                className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium text-slate-100 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-amber-300 ${doubtful ? "border-amber-400 bg-amber-100 text-slate-950" : "border-slate-600 hover:border-amber-300"}`}
              >
                <input
                  type="checkbox"
                  checked={doubtful}
                  disabled={feedback !== null || busy}
                  onChange={(event) => setDoubtful(event.target.checked)}
                  className="h-4 w-4 accent-amber-500"
                />
                <span aria-hidden="true" className="font-bold text-amber-500">
                  ?
                </span>
                <span>Dudosa</span>
              </label>
            </div>
            <h4 className="mt-2 font-semibold text-xl">{question.prompt}</h4>
            <div className="mt-4 grid gap-2">
              {question.options.map((option) => (
                <label
                  key={option.id}
                  className="flex cursor-pointer gap-3 rounded-xl border border-slate-700 p-3 hover:border-sky-400"
                >
                  <input
                    type="radio"
                    name={`batch-${question.id}`}
                    value={option.id}
                    disabled={feedback !== null || busy}
                    checked={choice === option.id}
                    onChange={() => setChoice(option.id)}
                  />
                  <span>{option.text}</span>
                </label>
              ))}
            </div>
            {feedback === null ? (
              <button
                type="button"
                disabled={choice === "" || busy}
                onClick={() => void answer()}
                className="mt-4 rounded-full bg-sky-400 px-5 py-2 font-semibold text-slate-950 disabled:opacity-50"
              >
                {busy ? "Guardando…" : "Responder"}
              </button>
            ) : (
              <div
                className={`mt-4 flex flex-col items-start gap-3 rounded-xl border p-4 ${feedback.good ? "border-emerald-700 bg-emerald-950/30" : "border-red-800 bg-red-950/30"}`}
              >
                <strong className="block">
                  {feedback.good ? "Respuesta correcta" : "Respuesta incorrecta"}
                </strong>
                <p className="mt-1 text-slate-200">
                  {feedback.good
                    ? "Has elegido la respuesta correcta."
                    : `Respuesta correcta: ${feedback.answer}`}
                </p>
                <button
                  type="button"
                  className="rounded-full bg-sky-400 px-5 py-2 font-semibold text-slate-950"
                  onClick={() => {
                    if (nextState !== null) setState(nextState);
                    setNextState(null);
                    setChoice("");
                    setDoubtful(false);
                    setFeedback(null);
                  }}
                >
                  Siguiente
                </button>
              </div>
            )}
          </article>
        )
      )}
    </div>
  );
}

function BatchReview({ review }: { readonly review: NonNullable<PracticeBatchState["review"]> }) {
  return (
    <section className="mt-5 grid gap-4" aria-labelledby="batch-review-title">
      <div>
        <h5 id="batch-review-title" className="font-semibold text-lg text-slate-100">
          Corrección de la tanda
        </h5>
        <p className="mt-1 text-sm text-slate-300">
          La corrección muestra la primera respuesta de cada pregunta; los refuerzos no cambian la
          nota.
        </p>
      </div>
      {review.map((item, index) => (
        <article
          key={`${item.question.id}-${item.question.version}`}
          className={`rounded-xl border p-4 ${item.correct ? "border-emerald-700/70 bg-emerald-950/20" : "border-red-800/70 bg-red-950/20"}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-slate-100">Pregunta {index + 1}</p>
            <div className="flex flex-wrap gap-2 text-sm font-medium">
              <span
                className={`rounded-full px-3 py-1 ${item.correct ? "bg-emerald-400 text-slate-950" : "bg-red-400 text-slate-950"}`}
              >
                {item.correct ? "Correcta" : "Incorrecta"}
              </span>
              {item.doubtful && (
                <span className="rounded-full bg-amber-300 px-3 py-1 text-slate-950">? Dudosa</span>
              )}
            </div>
          </div>
          <h6 className="mt-3 font-medium text-slate-100">{item.question.prompt}</h6>
          <ul className="mt-3 grid gap-2" aria-label="Opciones y corrección">
            {item.question.options.map((option) => {
              const selected = option.id === item.selectedOptionId;
              const correct = option.id === item.correctOptionId;
              return (
                <li
                  key={option.id}
                  className={`rounded-lg border px-3 py-2 text-sm ${correct ? "border-emerald-400 bg-emerald-950/40 text-emerald-100" : selected ? "border-red-400 bg-red-950/40 text-red-100" : "border-slate-700 text-slate-300"}`}
                >
                  <span>{option.text}</span>
                  <span className="ml-2 font-medium">
                    {selected && correct
                      ? "Tu respuesta · correcta"
                      : selected
                        ? "Tu respuesta"
                        : correct
                          ? "Respuesta correcta"
                          : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        </article>
      ))}
    </section>
  );
}

function DoubtfulComparison({
  comparison,
}: {
  readonly comparison: NonNullable<PracticeBatchState["comparison"]>;
}) {
  const format = (value: number) => value.toFixed(1);
  const effect = comparison.doubtfulNetEffect;
  const factual =
    effect === 0
      ? "En este intento, responder las dudosas no cambió los puntos netos."
      : `En este intento, responder las dudosas te ${effect > 0 ? "sumó" : "restó"} ${Math.abs(effect)} ${Math.abs(effect) === 1 ? "punto" : "puntos"} netos.`;
  return (
    <div className="mt-4 grid gap-3 rounded-xl border border-amber-400/50 bg-amber-50 p-4 text-slate-950">
      <p className="text-sm">
        La nota se calcula solo con la primera respuesta a las {comparison.total} preguntas de la
        tanda; los refuerzos posteriores no cuentan.
      </p>
      <div>
        <p className="font-semibold">Con tus respuestas dudosas</p>
        <p>
          {comparison.withDoubtfulAnswers.netPoints} puntos netos →{" "}
          {format(comparison.withDoubtfulAnswers.grade)}/10
        </p>
      </div>
      <div>
        <p className="font-semibold">Si las hubieras dejado en blanco</p>
        <p>
          {comparison.ifDoubtfulWereBlank.netPoints} puntos netos →{" "}
          {format(comparison.ifDoubtfulWereBlank.grade)}/10
        </p>
      </div>
      <p className="text-sm">{factual}</p>
    </div>
  );
}

function ModePicker({
  mode,
  onChange,
}: {
  readonly mode: "closed" | "open";
  readonly onChange: (mode: "closed" | "open") => void;
}) {
  return (
    <div className="flex gap-2 rounded-2xl bg-slate-950/60 p-2">
      <button
        type="button"
        className={`rounded-xl px-4 py-2 transition-all ${mode === "closed" ? "bg-sky-400 font-semibold text-slate-950" : "text-slate-200 hover:bg-slate-950/60"}`}
        onClick={() => onChange("closed")}
      >
        Test
      </button>
      <button
        type="button"
        className={`rounded-xl px-4 py-2 transition-all ${mode === "open" ? "bg-sky-400 font-semibold text-slate-950" : "text-slate-200 hover:bg-slate-950/60"}`}
        onClick={() => onChange("open")}
      >
        Respuesta abierta
      </button>
    </div>
  );
}

type OpenQuestion = {
  readonly id: string;
  readonly version: number;
  readonly prompt: string;
  readonly source: { readonly pages: readonly number[] };
};
type OpenAttempt = {
  readonly evaluation: {
    readonly status: string;
    readonly score?: number;
    readonly summary: string;
    readonly missing: readonly string[];
    readonly corrections: readonly string[];
  };
  readonly signal: "Again" | "Good" | null;
};
type OpenState = {
  readonly revision: number;
  readonly questions: readonly OpenQuestion[];
};
function OpenPracticeBoard({
  topic,
  onBack,
  onFinish,
}: {
  readonly topic: StudyTopic;
  readonly onBack: () => void;
  readonly onFinish: () => void;
}) {
  const [state, setState] = useState<OpenState | null>(null);
  const [position, setPosition] = useState(0);
  const [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState<OpenAttempt | null>(null);
  const [generating, setGenerating] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [error, setError] = useState("");
  const [submitRequestId, setSubmitRequestId] = useState<string | null>(null);
  const call = async <T,>(path: string, body?: unknown): Promise<T> => {
    const response = await fetch(
      `${apiClientConfig.apiUrl}${path}`,
      body === undefined
        ? {}
        : {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          },
    );
    const value = await readApiBody(response);
    if (!response.ok) throw new Error(errorMessage(value));
    return value as T;
  };
  useEffect(() => {
    setState(null);
    setPosition(0);
    setFeedback(null);
    setError("");
    void call<OpenState>(`/api/practice/topics/${topic.id}/practice/open`)
      .then((value) => setState(value))
      .catch((cause) => setError(errorMessage(cause)));
  }, [topic.id]);
  const prepare = async () => {
    if (generating || evaluating) return;
    setGenerating(true);
    setError("");
    try {
      const value = await call<OpenState>(
        `/api/practice/topics/${topic.id}/practice/open/questions`,
        { requestId: crypto.randomUUID(), count: 0 },
      );
      setState(value);
      setPosition(0);
      setAnswer("");
      setFeedback(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setGenerating(false);
    }
  };
  const selected = state?.questions[position] ?? null;
  const submit = async () => {
    if (!state || !selected || !answer.trim() || generating || evaluating) return;
    const requestId = submitRequestId ?? crypto.randomUUID();
    setSubmitRequestId(requestId);
    setEvaluating(true);
    setError("");
    try {
      const value = await call<{
        readonly practice: OpenState;
        readonly attempt: OpenAttempt;
      }>(`/api/practice/topics/${topic.id}/practice/open/answers`, {
        requestId,
        questionId: selected.id,
        questionVersion: selected.version,
        answer,
        expectedRevision: state.revision,
      });
      setState(value.practice);
      setFeedback(value.attempt);
      setSubmitRequestId(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setEvaluating(false);
    }
  };
  const finished =
    state !== null && state.questions.length > 0 && position >= state.questions.length;
  const next = () => {
    setPosition((current) => current + 1);
    setAnswer("");
    setFeedback(null);
  };
  const repeat = () => {
    setPosition(0);
    setAnswer("");
    setFeedback(null);
  };
  return (
    <div className="mt-5 grid gap-4">
      <ModePicker mode="open" onChange={(value) => value === "closed" && onBack()} />
      {error && (
        <p className="rounded-xl border border-red-800 bg-red-950/30 p-3 text-red-200" role="alert">
          {error}
        </p>
      )}
      {state === null ? (
        <p className="text-slate-400">Cargando preguntas abiertas…</p>
      ) : state.questions.length === 0 ? (
        <div className="rounded-2xl border border-slate-700 bg-slate-950/60 p-5">
          <h4 className="font-semibold text-lg">Aún no hay preguntas abiertas preparadas</h4>
          <p className="mt-2 text-slate-300">
            Prepararemos preguntas sobre las ideas importantes de todo el tema para que puedas
            explicarlas con tus propias palabras.
          </p>
          <button
            type="button"
            disabled={generating}
            className="mt-4 rounded-full bg-sky-400 px-5 py-2 font-semibold text-slate-950 disabled:opacity-50"
            onClick={() => void prepare()}
          >
            {generating ? "Preparando preguntas…" : "Preparar preguntas abiertas"}
          </button>
        </div>
      ) : finished ? (
        <div className="rounded-2xl border border-slate-700 bg-slate-950/60 p-5">
          <h4 className="font-semibold text-lg">Tanda completada</h4>
          <p className="mt-2 text-slate-300">
            Has explicado todas las ideas de esta tanda. Puedes repetirla para practicar de nuevo o
            terminar por ahora.
          </p>
          <button
            type="button"
            className="mt-4 rounded-full bg-sky-400 px-5 py-2 font-semibold text-slate-950"
            onClick={repeat}
          >
            Repetir tanda
          </button>
          <button
            type="button"
            className="ml-3 mt-4 rounded-full border border-slate-600 px-5 py-2"
            onClick={onFinish}
          >
            Terminar
          </button>
        </div>
      ) : (
        selected !== null && (
          <article className="rounded-2xl border border-slate-700 bg-slate-950/60 p-5">
            <p className="text-sky-300 text-sm">
              Pregunta {position + 1} de {state.questions.length}
            </p>
            <h4 className="mt-2 font-semibold text-xl">{selected.prompt}</h4>
            <textarea
              className="mt-4 min-h-36 w-full rounded-xl border border-slate-600 bg-slate-950 p-3 text-slate-100"
              value={answer}
              disabled={feedback !== null || evaluating}
              onChange={(event) => setAnswer(event.target.value)}
              placeholder="Escribe tu respuesta con tus palabras…"
            />
            {feedback === null ? (
              <button
                type="button"
                disabled={evaluating || !answer.trim()}
                className="mt-3 rounded-full bg-sky-400 px-5 py-2 font-semibold text-slate-950 disabled:opacity-50"
                onClick={() => void submit()}
              >
                {evaluating ? "Comprobando…" : "Responder"}
              </button>
            ) : (
              <div
                className={`mt-4 rounded-xl border p-4 ${feedback.signal === "Good" ? "border-emerald-700 bg-emerald-950/30" : feedback.signal === "Again" ? "border-red-800 bg-red-950/30" : "border-slate-600"}`}
              >
                <strong>
                  {feedback.evaluation.status === "not-evaluable" ||
                  feedback.evaluation.score === undefined
                    ? "No evaluable"
                    : `${feedback.evaluation.score}/10`}
                </strong>
                <p className="mt-1 text-slate-200">{feedback.evaluation.summary}</p>
                {feedback.signal === "Again" && feedback.evaluation.missing.length > 0 && (
                  <p className="mt-2 text-slate-100">
                    <span className="font-semibold">Te ha faltado explicar que </span>
                    {feedback.evaluation.missing.join(". ")}
                  </p>
                )}
                {feedback.signal === "Again" && feedback.evaluation.corrections.length > 0 && (
                  <p className="mt-2 text-slate-100">
                    <span className="font-semibold">Conviene corregir: </span>
                    {feedback.evaluation.corrections.join(". ")}
                  </p>
                )}
                <button
                  type="button"
                  className="mt-3 rounded-full bg-sky-400 px-5 py-2 font-semibold text-slate-950"
                  onClick={next}
                >
                  Siguiente
                </button>
              </div>
            )}
          </article>
        )
      )}
    </div>
  );
}
