import { useAtomRefresh } from "@effect/atom-react";
import type { AgentMessage } from "@proxus/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { Streamdown } from "streamdown";
import "streamdown/styles.css";
import { artifactsQuery } from "../domain/artifacts/atoms.ts";
import { materialsQuery } from "../domain/materials/atoms.ts";
import { applyInvalidations, invalidationsForToolCall } from "../domain/tutor/invalidation.ts";
import { streamTutorMessage } from "../domain/tutor/stream.ts";

const SCROLL_THRESHOLD = 80;

const starterPrompts = [
  "List my uploaded materials",
  "Create a short quiz from my materials",
  "Explain the hardest concept in my notes step by step"
] as const;

export function Chat() {
  const [messages, setMessages] = useState<readonly AgentMessage[]>([]);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [version, setVersion] = useState("1.2.0");
  const [isAtBottom, setIsAtBottom] = useState(true);
  const refreshArtifacts = useAtomRefresh(artifactsQuery);
  const refreshMaterials = useAtomRefresh(materialsQuery);
  const pendingInvalidations = useRef<Array<ReturnType<typeof invalidationsForToolCall>>>([]);
  const scrollRef = useRef<HTMLElement>(null);
  const shouldAutoScroll = useRef(true);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    shouldAutoScroll.current = true;
    setIsAtBottom(true);
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < SCROLL_THRESHOLD;
    shouldAutoScroll.current = atBottom;
    setIsAtBottom(atBottom);
  }, []);

  useEffect(() => {
    if (shouldAutoScroll.current) {
      scrollToBottom("smooth");
    }
  }, [messages, isSending, scrollToBottom]);

  const submit = async (nextInput: string) => {
    const trimmed = nextInput.trim();
    if (trimmed.length === 0 || isSending) {
      return;
    }

    setInput("");
    shouldAutoScroll.current = true;
    setMessages((current) => [...current, { role: "user" as const, content: trimmed }]);
    setIsSending(true);
    setError(undefined);
    setVersion((v) => {
      const parts = v.split(".");
      parts[2] = String(Number(parts[2]) + 1);
      return parts.join(".");
    });
    pendingInvalidations.current = [];

    try {
      for await (const event of streamTutorMessage({
        input: trimmed,
        messages,
        maxSteps: 8
      })) {
        if (event.type === "done") {
          continue;
        }

        const message = event.message;

        if (message.role === "user") {
          continue;
        }

        if (message.role === "assistant" && /^Tool call/i.test(message.content.trim())) {
          continue;
        }

        setMessages((current) => [...current, message]);

        if (message.role === "tool-call") {
          pendingInvalidations.current.push(invalidationsForToolCall(message));
        }

        if (message.role === "tool-result") {
          const keys = pendingInvalidations.current.shift() ?? [];
          if (!message.isFailure) {
            applyInvalidations(keys, {
              refreshArtifacts,
              refreshMaterials
            });
          }
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setIsSending(false);
    }
  };

  return (
    <main className="grid h-screen max-h-screen min-w-0 grid-rows-[auto_1fr_auto_auto] bg-slate-950 max-md:h-auto max-md:max-h-none">
      <header className="flex items-center justify-between gap-4 border-slate-800 border-b px-6 py-5">
        <div>
          <p className="mb-1 font-bold text-sky-400 text-xs uppercase tracking-widest">Ephemeral session v{version}</p>
          <h1 className="m-0 font-bold text-3xl text-slate-100">Academic tutor</h1>
        </div>
        <button
          className="flex items-center gap-2 rounded-full border border-slate-700 px-4 py-2 text-slate-300 transition-colors hover:border-red-500 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-30"
          type="button"
          onClick={() => {
            setMessages([]);
            setIsAtBottom(true);
            shouldAutoScroll.current = true;
          }}
          disabled={messages.length === 0}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
          Clear
        </button>
      </header>

      <section
        ref={scrollRef}
        onScroll={handleScroll}
        className="relative flex flex-col gap-4 overflow-y-auto p-6"
        aria-live="polite"
      >
        {messages.length === 0
          ? (
              <div className="m-auto w-full max-w-3xl text-center">
                <h2 className="m-0 text-balance font-bold text-4xl text-slate-100 leading-tight md:text-6xl">
                  Ask about your materials, notes, quizzes, or tests.
                </h2>
                <p className="mt-4 text-slate-400">The chat history lives only in browser memory. Refreshing starts over.</p>
                <div className="mt-6 grid grid-cols-3 gap-3 max-lg:grid-cols-1">
                  {starterPrompts.map((prompt) => (
                    <button
                      className="rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-200 transition-all hover:border-sky-400 hover:bg-slate-800"
                      key={prompt}
                      type="button"
                      onClick={() => void submit(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )
          : (
              <>
                {messages.map((message, index) =>
                  message.role === "assistant"
                    ? (
                        <MessageBubble
                          key={index}
                          message={message}
                          onSaveArtifact={() => void submit("Save your previous response as a note artifact. Use the artifacts create CLI command to persist it. Title it appropriately based on its content.")}
                          disabled={isSending}
                        />
                      )
                    : <MessageBubble key={index} message={message} disabled={isSending} />
                )}
                {isSending && <ThinkingIndicator messages={messages} />}
              </>
            )}

        {messages.length > 0 && !isAtBottom && (
          <button
            className="sticky bottom-4 ml-auto flex h-10 w-10 items-center justify-center rounded-full border border-slate-600 bg-slate-800/90 text-slate-200 shadow-lg backdrop-blur-sm transition-all hover:border-sky-400 hover:bg-slate-700"
            type="button"
            onClick={() => scrollToBottom("smooth")}
            aria-label="Scroll to bottom"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>
          </button>
        )}
      </section>

      {error === undefined ? null : (
        <p className="m-0 flex items-center gap-2 px-6 pb-3 text-red-300">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/></svg>
          {error}
        </p>
      )}

      <form
        className="grid grid-cols-[1fr_auto] gap-3 border-slate-800 border-t bg-slate-950/90 px-6 pt-4 pb-6 backdrop-blur-sm"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(input);
        }}
      >
        <textarea
          className="w-full resize-y rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-slate-100 transition-colors outline-none placeholder:text-slate-500 focus:border-transparent focus:ring-2 focus:ring-sky-400"
          value={input}
          onChange={(event) => setInput(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void submit(input);
            }
          }}
          placeholder="Ask your tutor something…"
          rows={3}
        />
        <button
          className="self-end rounded-full border border-slate-700 bg-slate-900 px-5 py-3 font-medium text-slate-100 transition-all hover:border-sky-400 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-30"
          type="submit"
          disabled={isSending || input.trim().length === 0}
        >
          {isSending ? "Thinking…" : "Send"}
        </button>
      </form>
    </main>
  );
}

function ThinkingIndicator({ messages }: { readonly messages: readonly AgentMessage[] }) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message?.role === "assistant") {
      return null;
    }
    if (message?.role === "user") {
      break;
    }
  }

  return (
    <article className="max-w-3xl self-start rounded-2xl border border-slate-800 bg-slate-900 p-4">
      <span className="mb-2 block font-bold text-sky-400 text-xs uppercase tracking-wide">Tutor</span>
      <div className="flex gap-1.5 text-slate-400">
        <span className="inline-block h-2 w-2 animate-bounce rounded-full bg-slate-500" style={{ animationDelay: "0ms" }} />
        <span className="inline-block h-2 w-2 animate-bounce rounded-full bg-slate-500" style={{ animationDelay: "150ms" }} />
        <span className="inline-block h-2 w-2 animate-bounce rounded-full bg-slate-500" style={{ animationDelay: "300ms" }} />
      </div>
    </article>
  );
}

function MessageBubble({
  message,
  onSaveArtifact,
  disabled
}: {
  readonly message: AgentMessage;
  readonly onSaveArtifact?: () => void;
  readonly disabled?: boolean;
}) {
  if (message.role === "tool-call" || message.role === "tool-result") {
    return null;
  }

  const isUser = message.role === "user";

  return (
    <article
      className={`group relative max-w-3xl rounded-2xl border p-4 transition-colors ${
        isUser
          ? "self-end border-blue-700 bg-blue-950"
          : "self-start border-slate-800 bg-slate-900"
      }`}
    >
      <span className="mb-2 block font-bold text-sky-400 text-xs uppercase tracking-wide">
        {isUser ? "You" : "Tutor"}
      </span>
      <div className="text-slate-100 leading-7">
        <Streamdown>{message.content}</Streamdown>
      </div>

      {!isUser && onSaveArtifact && (
        <button
          className="absolute top-3 right-3 flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-400 opacity-0 transition-all hover:border-sky-500 hover:text-sky-300 group-hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-30"
          type="button"
          onClick={onSaveArtifact}
          disabled={disabled}
          title="Save as artifact"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
          <span className="text-xs">Save</span>
        </button>
      )}
    </article>
  );
}
