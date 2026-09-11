import { useAtomRefresh } from "@effect/atom-react";
import type { AgentMessage } from "@proxus/shared";
import { useEffect, useRef, useState } from "react";
import { Streamdown } from "streamdown";
import "streamdown/styles.css";
import { artifactsQuery } from "../domain/artifacts/atoms.ts";
import { materialsQuery } from "../domain/materials/atoms.ts";
import { applyInvalidations, invalidationsForToolCall } from "../domain/tutor/invalidation.ts";
import { streamTutorMessage } from "../domain/tutor/stream.ts";
import { useAutoResizeTextarea } from "../lib/useAutoResizeTextarea.ts";

const starterPrompts = [
  "Lista mis materiales subidos",
  "Crea un quiz breve a partir de mis materiales",
  "Explica paso a paso el concepto más difícil de mis apuntes",
] as const;

const messagesStorageKey = "proxus:general-chat:messages";
const draftStorageKey = "proxus:general-chat:draft";

function readMessages(): readonly AgentMessage[] {
  try {
    const stored = localStorage.getItem(messagesStorageKey);
    return stored === null ? [] : (JSON.parse(stored) as readonly AgentMessage[]);
  } catch {
    return [];
  }
}

export function Chat({
  presentation = "main",
  canFinish = false,
  onFinish,
}: {
  readonly presentation?: "main" | "overlay";
  readonly canFinish?: boolean;
  readonly onFinish?: () => void;
}) {
  const [messages, setMessages] = useState<readonly AgentMessage[]>(readMessages);
  const [input, setInput] = useState(() => localStorage.getItem(draftStorageKey) ?? "");
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [menuOpen, setMenuOpen] = useState(false);
  const refreshArtifacts = useAtomRefresh(artifactsQuery);
  const refreshMaterials = useAtomRefresh(materialsQuery);
  const pendingInvalidations = useRef<Array<ReturnType<typeof invalidationsForToolCall>>>([]);
  // State updates are asynchronous, so this also protects against a held Enter key.
  const sendingRef = useRef(false);
  const messagesRef = useRef<HTMLElement>(null);
  const followMessagesRef = useRef(true);
  const [hasNewMessage, setHasNewMessage] = useState(false);
  const composerRef = useAutoResizeTextarea(input);

  const scrollMessagesToBottom = (smooth = false) => {
    const node = messagesRef.current;
    if (node === null) return;
    node.scrollTo({
      top: node.scrollHeight,
      behavior:
        smooth && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "smooth"
          : "auto",
    });
    followMessagesRef.current = true;
    setHasNewMessage(false);
  };

  const trackMessagesScroll = () => {
    const node = messagesRef.current;
    if (node === null) return;
    followMessagesRef.current = node.scrollHeight - node.scrollTop - node.clientHeight <= 80;
    if (followMessagesRef.current) setHasNewMessage(false);
  };

  useEffect(() => {
    localStorage.setItem(messagesStorageKey, JSON.stringify(messages));
  }, [messages]);

  useEffect(() => {
    localStorage.setItem(draftStorageKey, input);
  }, [input]);

  useEffect(() => {
    if (followMessagesRef.current) requestAnimationFrame(() => scrollMessagesToBottom());
    else setHasNewMessage(true);
  }, [messages.length]);

  const submit = async (nextInput: string) => {
    const trimmed = nextInput.trim();
    if (trimmed.length === 0 || sendingRef.current) {
      return;
    }

    sendingRef.current = true;
    followMessagesRef.current = true;
    requestAnimationFrame(() => scrollMessagesToBottom(true));
    setIsSending(true);
    // Show the submitted message only in the transcript while it is in flight.
    // If it fails, the catch below restores it unless the learner has started a new draft.
    setInput("");
    setError(undefined);
    pendingInvalidations.current = [];

    try {
      for await (const event of streamTutorMessage({
        input: trimmed,
        messages,
        maxSteps: 8,
      })) {
        if (event.type === "error") throw new Error(event.message);
        if (event.type === "done") {
          continue;
        }

        const message = event.message;
        setMessages((current) => [...current, message]);

        if (message.role === "tool-call") {
          pendingInvalidations.current.push(invalidationsForToolCall(message));
        }

        if (message.role === "tool-result") {
          const keys = pendingInvalidations.current.shift() ?? [];
          if (!message.isFailure) {
            applyInvalidations(keys, {
              refreshArtifacts,
              refreshMaterials,
            });
          }
        }
      }

      setInput("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setInput((current) => (current.trim().length === 0 ? trimmed : current));
    } finally {
      sendingRef.current = false;
      setIsSending(false);
    }
  };

  return (
    <main className="grid h-screen max-h-screen min-w-0 grid-rows-[auto_1fr_auto_auto] bg-slate-950 max-md:h-auto max-md:max-h-none">
      <header className="flex items-center justify-between gap-4 border-slate-800 border-b px-6 py-5">
        <div>
          <h1 className="m-0 font-bold text-3xl text-slate-100">Tutor</h1>
        </div>
        {presentation === "main" ? (
          <div className="relative">
            <button
              aria-label="Opciones del chat"
              aria-expanded={menuOpen}
              className="grid size-9 place-items-center rounded-lg text-slate-400 hover:bg-slate-950/60 hover:text-slate-200"
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
            >
              ⋮
            </button>
            {menuOpen && (
              <div className="absolute right-0 top-11 z-20 min-w-44 rounded-xl border border-slate-700 bg-slate-900 p-1 shadow-xl">
                <button
                  className="w-full rounded-lg px-3 py-2 text-left text-sm text-slate-200 hover:bg-slate-950/60 disabled:opacity-50"
                  type="button"
                  disabled={messages.length === 0}
                  onClick={() => {
                    setMessages([]);
                    setInput("");
                    localStorage.removeItem(messagesStorageKey);
                    localStorage.removeItem(draftStorageKey);
                    setMenuOpen(false);
                  }}
                >
                  Limpiar chat
                </button>
                {canFinish && (
                  <button
                    className="w-full rounded-lg px-3 py-2 text-left text-sm text-slate-200 hover:bg-slate-950/60"
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onFinish?.();
                    }}
                  >
                    Terminar por hoy
                  </button>
                )}
              </div>
            )}
          </div>
        ) : null}
      </header>

      <section
        ref={messagesRef}
        onScroll={trackMessagesScroll}
        className="proxus-scroll flex flex-col gap-4 overflow-y-auto p-6"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <div className="m-auto w-full max-w-3xl text-center">
            <h2 className="m-0 text-balance font-bold text-2xl text-slate-100 leading-tight sm:text-3xl md:text-5xl">
              Pregunta por tus materiales o fases de aprendizaje
            </h2>
            <div className="mt-6 grid grid-cols-3 gap-3 max-lg:grid-cols-1">
              {starterPrompts.map((prompt) => (
                <button
                  className="rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-200 hover:border-sky-400"
                  key={prompt}
                  type="button"
                  onClick={() => void submit(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((message, index) => <MessageBubble key={index} message={message} />)
        )}
        {hasNewMessage ? (
          <button
            type="button"
            className="sticky bottom-2 self-center rounded-full border border-violet-400 bg-slate-900 px-3 py-1 text-sm text-violet-200"
            onClick={() => scrollMessagesToBottom(true)}
          >
            Nuevo mensaje ↓
          </button>
        ) : null}
      </section>

      {error === undefined ? null : <p className="m-0 px-6 pb-3 text-red-200">{error}</p>}

      <form
        className="grid grid-cols-[1fr_auto] gap-3 border-slate-800 border-t bg-slate-950/90 px-6 pt-4 pb-6"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(input);
        }}
      >
        <textarea
          ref={composerRef}
          className="chat-composer w-full rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-slate-100 placeholder:text-slate-400 outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-400"
          value={input}
          onChange={(event) => setInput(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void submit(input);
            }
          }}
          placeholder="Pregunta a tu tutor…"
          rows={1}
        />
        <button
          className="self-end rounded-full border border-violet-400 bg-violet-500 px-5 py-3 text-white hover:bg-violet-600 disabled:cursor-not-allowed disabled:opacity-50"
          type="submit"
          disabled={isSending || input.trim().length === 0}
        >
          {isSending ? "Pensando…" : "Enviar"}
        </button>
      </form>
    </main>
  );
}

function MessageBubble({ message }: { readonly message: AgentMessage }) {
  if (message.role === "tool-call" || message.role === "tool-result") {
    return null;
  }

  return (
    <article
      className={
        message.role === "user"
          ? "max-w-3xl self-end rounded-2xl border border-violet-400 bg-violet-950/20 p-4"
          : "max-w-3xl self-start rounded-2xl border border-slate-800 bg-slate-900 p-4"
      }
    >
      <span className="mb-2 block font-bold text-violet-300 text-xs uppercase tracking-wide">
        {message.role === "user" ? "Tú" : "Tutor"}
      </span>
      <div className="text-slate-100 leading-7">
        <Streamdown>{message.content}</Streamdown>
      </div>
    </article>
  );
}
