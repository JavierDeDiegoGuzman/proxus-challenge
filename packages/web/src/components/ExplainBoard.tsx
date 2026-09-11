import type {
  ExplainBlock,
  ExplainReport,
  ExplainSession,
  ExplainState,
  FinishExplainResponse,
  SendExplainMessageResponse,
  StartExplainResponse,
  StudyTopic,
} from "@proxus/shared";
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { apiClientConfig } from "../api-client/config.ts";
import { useAutoResizeTextarea } from "../lib/useAutoResizeTextarea.ts";
import { PhaseInfo } from "./PhaseInfo.tsx";
type State = Pick<ExplainState, "revision" | "blocks" | "sessions">;
async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(
    `${apiClientConfig.apiUrl}${path}`,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const raw = await r.text();
  let v: unknown = null;
  try {
    v = raw.length === 0 ? null : JSON.parse(raw);
  } catch {
    throw new Error(
      "No hemos detectado una explicación. Puedes volver a grabar o seguir escribiendo.",
    );
  }
  if (!r.ok)
    throw new Error(
      (v as { message?: string } | null)?.message ?? "No se pudo continuar la explicación.",
    );
  return v as T;
}
export function ExplainBoard({ topic, onClose }: { topic: StudyTopic; onClose: () => void }) {
  const [state, setState] = useState<State | null>(null),
    [sessionId, setSessionId] = useState<string | null>(() =>
      localStorage.getItem(`proxus:explain-session:${topic.id}`),
    ),
    [draft, setDraft] = useState(""),
    [loading, setLoading] = useState(true),
    [sending, setSending] = useState(false),
    [finishing, setFinishing] = useState(false),
    [error, setError] = useState(""),
    [messageId, setMessageId] = useState<string | null>(null),
    [finishId, setFinishId] = useState<string | null>(null),
    [choice, setChoice] = useState(false);
  const sendLock = useRef(false),
    finishLock = useRef(false);
  const session = useMemo(
    () => state?.sessions.find((s) => s.id === sessionId) ?? null,
    [state, sessionId],
  );
  const reload = async () => {
    setLoading(true);
    try {
      const v = await api<ExplainState>(`/api/explain/topics/${topic.id}/explain`);
      setState(v);
      const s = v.sessions.find((x: ExplainSession) => x.id === sessionId) ?? v.sessions.at(-1);
      if (s) {
        setSessionId(s.id);
        localStorage.setItem(`proxus:explain-session:${topic.id}`, s.id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void reload();
  }, [topic.id]);
  const start = async (blockId: string) => {
    setLoading(true);
    setError("");
    try {
      const value = await api<StartExplainResponse>(
        `/api/explain/topics/${topic.id}/explain/sessions`,
        {
          requestId: crypto.randomUUID(),
          blockId,
        },
      );
      setState(value.explain);
      setSessionId(value.session.id);
      localStorage.setItem(`proxus:explain-session:${topic.id}`, value.session.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  };
  const send = async (): Promise<State | null> => {
    if (!state || !session || !draft.trim() || loading || sendLock.current || finishLock.current)
      return null;
    sendLock.current = true;
    setSending(true);
    setError("");
    const id = messageId ?? crypto.randomUUID();
    setMessageId(id);
    try {
      const v = await api<SendExplainMessageResponse>(
        `/api/explain/topics/${topic.id}/explain/sessions/${session.id}/messages`,
        {
          requestId: id,
          content: draft.trim(),
          expectedRevision: state.revision,
        },
      );
      setState(v.explain);
      setDraft("");
      setMessageId(null);
      return v.explain;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  };
  const finish = async (current: State | null = state) => {
    if (!current || !session || loading || sendLock.current || finishLock.current) return;
    finishLock.current = true;
    setFinishing(true);
    setError("");
    const id = finishId ?? crypto.randomUUID();
    setFinishId(id);
    try {
      const v = await api<FinishExplainResponse>(
        `/api/explain/topics/${topic.id}/explain/sessions/${session.id}/finish`,
        {
          requestId: id,
          expectedRevision: current.revision,
        },
      );
      setState(v.explain);
      setFinishId(null);
      setChoice(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      finishLock.current = false;
      setFinishing(false);
    }
  };
  const busy = loading || sending || finishing;
  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col p-8">
      <header className="flex-none">
        <PhaseInfo
          label="Fase 3 · Explica"
          tone="violet"
          description="¿Por qué Sócrates? Esta fase se inspira en la mayéutica socrática: en lugar de darte la respuesta, el tutor te guía con preguntas, repreguntas y pequeñas pistas para detectar lagunas y construir o reformular la explicación por ti mismo."
        />
        <h3 className="mt-1 font-semibold text-2xl text-slate-100">Explica y profundiza</h3>
        <p className="mt-2 text-slate-400">
          Elige un tema. Sócrates adapta sus preguntas al recorrido sin mostrar valoraciones hasta
          el informe final.
        </p>
        {error && (
          <p className="mt-3 rounded-xl border border-red-800 bg-red-950/30 p-3 text-red-200">
            {error}
          </p>
        )}
      </header>
      {state === null ? (
        <p className="mt-5">
          {loading ? "Preparando bloques del tema…" : "No se han podido preparar los bloques."}
        </p>
      ) : (
        <Chat
          blocks={state.blocks}
          session={session}
          draft={draft}
          busy={busy}
          sending={sending}
          finishing={finishing}
          choice={choice}
          setDraft={setDraft}
          send={send}
          finish={finish}
          setChoice={setChoice}
          start={start}
          returnToSocrates={() => {
            setSessionId(null);
            setDraft("");
            localStorage.removeItem(`proxus:explain-session:${topic.id}`);
          }}
        />
      )}
    </section>
  );
}
function Chat(p: {
  blocks: readonly ExplainBlock[];
  session: ExplainSession | null;
  draft: string;
  busy: boolean;
  sending: boolean;
  finishing: boolean;
  choice: boolean;
  setDraft: Dispatch<SetStateAction<string>>;
  send: () => Promise<State | null>;
  finish: (s?: State | null) => Promise<void>;
  setChoice: (v: boolean) => void;
  start: (blockId: string) => void;
  returnToSocrates: () => void;
}) {
  const scroll = useRef<HTMLDivElement>(null),
    content = useRef<HTMLDivElement>(null),
    follow = useRef(true),
    oldSession = useRef<string | null>(null);
  const [pending, setPending] = useState<string | null>(null),
    [newMessage, setNewMessage] = useState(false),
    [recording, setRecording] = useState(false),
    [transcribing, setTranscribing] = useState(false),
    [recordSeconds, setRecordSeconds] = useState(0),
    [voiceError, setVoiceError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null),
    stream = useRef<MediaStream | null>(null),
    chunks = useRef<Blob[]>([]),
    cancelled = useRef(false),
    started = useRef(0);
  const composerRef = useAutoResizeTextarea(p.draft, 176);
  const stopTracks = () => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  };
  useEffect(
    () => () => {
      cancelled.current = true;
      recorder.current?.state === "recording" && recorder.current.stop();
      stopTracks();
    },
    [],
  );
  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(
      () => setRecordSeconds(Math.floor((Date.now() - started.current) / 1000)),
      500,
    );
    return () => window.clearInterval(id);
  }, [recording]);
  const transcribe = async (blob: Blob) => {
    if (blob.size === 0) {
      setVoiceError("No hemos detectado una explicación. Puedes volver a grabar.");
      return;
    }
    setTranscribing(true);
    setVoiceError("");
    const sessionId = p.session?.id;
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(new Error("No se ha podido leer el audio."));
        reader.readAsDataURL(blob);
      });
      const result = (await api("/api/explain/transcription", {
        audioBase64: base64,
        mimeType: blob.type.split(";")[0] || "audio/webm",
      })) as { transcript: string };
      if (!result.transcript?.trim())
        throw new Error(
          "No hemos detectado ninguna palabra. Puedes volver a grabar o seguir escribiendo.",
        );
      if (!cancelled.current && p.session?.id === sessionId)
        p.setDraft((p.draft ? `${p.draft}\n` : "") + result.transcript);
    } catch (cause) {
      setVoiceError(
        cause instanceof Error ? cause.message : "No se ha podido transcribir. Puedes reintentar.",
      );
    } finally {
      setTranscribing(false);
    }
  };
  const beginRecording = async () => {
    if (
      recording ||
      transcribing ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setVoiceError("No hay un micrófono compatible. Puedes seguir escribiendo.");
      return;
    }
    try {
      cancelled.current = false;
      const source = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((value) =>
        MediaRecorder.isTypeSupported(value),
      );
      const next = new MediaRecorder(source, type ? { mimeType: type } : undefined);
      stream.current = source;
      chunks.current = [];
      recorder.current = next;
      next.ondataavailable = (event) => {
        if (event.data.size) chunks.current.push(event.data);
      };
      next.onstop = () => {
        stopTracks();
        setRecording(false);
        if (!cancelled.current)
          void transcribe(new Blob(chunks.current, { type: next.mimeType || "audio/webm" }));
      };
      started.current = Date.now();
      setRecordSeconds(0);
      setVoiceError("");
      setRecording(true);
      next.start();
      window.setTimeout(() => {
        if (next.state === "recording") next.stop();
      }, 180_000);
    } catch {
      setVoiceError("No se ha concedido acceso al micrófono. Puedes seguir escribiendo.");
    }
  };
  const stopRecording = (cancel = false) => {
    cancelled.current = cancel;
    if (recorder.current?.state === "recording") recorder.current.stop();
    else stopTracks();
  };
  const bottom = (smooth = false) => {
    const n = scroll.current;
    if (!n) return;
    n.scrollTo({
      top: n.scrollHeight,
      behavior:
        smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto",
    });
    follow.current = true;
    setNewMessage(false);
  };
  const track = () => {
    const n = scroll.current;
    if (!n) return;
    follow.current = n.scrollHeight - n.scrollTop - n.clientHeight <= 80;
    if (follow.current) setNewMessage(false);
  };
  const submit = async (): Promise<State | null> => {
    const text = p.draft.trim();
    if (!text || p.busy) return null;
    follow.current = true;
    setNewMessage(false);
    setPending(text);
    requestAnimationFrame(() => bottom(true));
    const result = await p.send();
    setPending(null);
    if (result) requestAnimationFrame(() => bottom());
    return result;
  };
  useEffect(() => {
    if (!p.session) return;
    if (oldSession.current !== p.session.id) {
      oldSession.current = p.session.id;
      requestAnimationFrame(() => bottom());
    } else if (follow.current) requestAnimationFrame(() => bottom());
    else setNewMessage(true);
  }, [p.session?.id, p.session?.messages.length]);
  useEffect(() => {
    const n = content.current;
    if (!n) return;
    const o = new ResizeObserver(() => {
      if (follow.current) bottom();
    });
    o.observe(n);
    return () => o.disconnect();
  }, []);
  if (!p.session) {
    const first = p.blocks[0];
    return (
      <div className="mt-5">
        <button
          type="button"
          disabled={!first || p.busy}
          className="rounded-full bg-violet-400 px-5 py-2 font-semibold text-slate-950"
          onClick={() => first && void p.start(first.id)}
        >
          Empezar explicación
        </button>
      </div>
    );
  }
  if (p.session.report)
    return (
      <div className="proxus-scroll mt-5 min-h-0 flex-1 overflow-y-auto">
        <Report report={p.session.report} />
        <button
          type="button"
          className="mt-4 rounded-full bg-violet-400 px-5 py-2 font-semibold text-slate-950 disabled:opacity-50"
          onClick={p.returnToSocrates}
        >
          Volver con Sócrates
        </button>
      </div>
    );
  const canFinish = p.session.messages.some((m) => m.role === "student");
  return (
    <div className="mt-5 flex min-h-0 flex-1 flex-col">
      <div
        ref={scroll}
        onScroll={track}
        className="proxus-scroll min-h-0 flex-1 overflow-y-auto pr-1"
      >
        <div ref={content} className="space-y-3">
          {p.session.messages.map((m) => (
            <article
              key={m.id}
              className={
                m.role === "student"
                  ? "ml-8 rounded-2xl bg-sky-950/60 p-4"
                  : "mr-8 rounded-2xl border border-violet-900/70 bg-violet-950/30 p-4"
              }
            >
              <p className="mb-1 font-bold text-xs uppercase tracking-widest text-slate-400">
                {m.role === "student" ? "Tú" : "Sócrates"}
              </p>
              <p className="whitespace-pre-wrap text-slate-100">{m.content}</p>
            </article>
          ))}
          {pending && (
            <article className="ml-8 rounded-2xl bg-sky-950/60 p-4">
              <p className="mb-1 font-bold text-xs uppercase tracking-widest text-slate-400">Tú</p>
              <p className="whitespace-pre-wrap text-slate-100">{pending}</p>
            </article>
          )}
          {p.sending && (
            <p className="mr-8 rounded-2xl border border-violet-900/70 bg-violet-950/30 p-4 text-slate-300">
              Sócrates está pensando…
            </p>
          )}
        </div>
      </div>
      {newMessage && (
        <button
          type="button"
          className="mt-2 self-start rounded-full border border-violet-400 px-3 py-1 text-sm text-violet-200"
          onClick={() => bottom(true)}
        >
          Nuevo mensaje ↓
        </button>
      )}
      <div className="flex-none">
        {voiceError && <p className="mt-2 text-sm text-red-200">{voiceError}</p>}
        <textarea
          ref={composerRef}
          value={p.draft}
          disabled={p.busy}
          onChange={(e) => p.setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          className="chat-composer socrates-composer mt-4 w-full rounded-2xl border border-slate-600 bg-slate-950 p-3 text-slate-100 outline-none focus:border-violet-400 disabled:opacity-60"
          placeholder="Responde con tus propias palabras…"
          rows={1}
        />
        <div className="mt-3 flex flex-wrap gap-3">
          {recording ? (
            <div className="flex items-center gap-2 rounded-full border border-red-300 bg-red-50 px-3 py-2 text-sm text-slate-950">
              <span className="size-2 rounded-full bg-red-500" />
              Grabando · {recordSeconds}s (máx. 3 min)
              <button
                type="button"
                className="font-semibold underline"
                onClick={() => stopRecording()}
              >
                Detener
              </button>
              <button type="button" className="underline" onClick={() => stopRecording(true)}>
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              title="Dictar explicación"
              aria-label="Dictar explicación"
              disabled={p.busy || transcribing}
              onClick={() => void beginRecording()}
              className="rounded-full border border-slate-600 px-4 py-2 text-slate-100 disabled:opacity-50"
            >
              🎙 <span className="sr-only">Dictar explicación</span>
            </button>
          )}
          {transcribing && <p className="self-center text-sm text-slate-400">Transcribiendo…</p>}
          <button
            type="button"
            disabled={p.busy || !p.draft.trim()}
            onClick={() => void submit()}
            className="rounded-full bg-violet-400 px-5 py-2 font-semibold text-slate-950 disabled:opacity-50"
          >
            Enviar respuesta
          </button>
          <button
            type="button"
            disabled={p.busy || recording || transcribing || !canFinish}
            onClick={() => (p.draft.trim() ? p.setChoice(true) : void p.finish())}
            className="rounded-full border border-violet-400 bg-white px-5 py-2 font-semibold text-slate-100 disabled:bg-slate-100 disabled:opacity-100"
          >
            {p.finishing ? "Preparando informe…" : "Finalizar explicación"}
          </button>
        </div>
      </div>
      {p.choice && (
        <div className="mt-4">
          <button type="button" onClick={() => void submit().then((x) => x && p.finish(x))}>
            Enviar y finalizar
          </button>
        </div>
      )}
    </div>
  );
}
function Report({ report }: { report: ExplainReport }) {
  const section = (title: string, items: string[], empty: string) => (
    <section className="rounded-2xl border border-slate-700 bg-slate-950/60 p-4">
      <h5 className="font-semibold text-violet-200">{title}</h5>
      {items.length > 0 ? (
        <ul className="mt-2 list-disc pl-5 text-slate-200">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-slate-400">{empty}</p>
      )}
    </section>
  );
  return (
    <div className="explain-report mt-5 grid gap-3">
      <h4 className="font-semibold text-xl text-slate-100">Informe de explicación</h4>
      {section(
        "Fortalezas",
        report.strengths.map((item) => item.idea),
        "No hay evidencias suficientes para afirmar fortalezas concretas.",
      )}
      {section(
        "Lagunas",
        report.gaps.map(
          (item) => `${item.kind === "absent" ? "No tratada" : "Incompleta"}: ${item.idea}`,
        ),
        "No se han identificado lagunas comprobables.",
      )}
      {section(
        "Errores",
        report.errors.map((item) => `${item.claim} → ${item.correction}. ${item.rationale}`),
        "No se han identificado errores demostrados.",
      )}
      {section("Siguiente recomendación", [report.recommendation], "")}
    </div>
  );
}
