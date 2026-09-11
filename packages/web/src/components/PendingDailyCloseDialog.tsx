import { useEffect, useRef, useState } from "react";
import { apiClientConfig } from "../api-client/config.ts";

type Pending = { close: { id: string; note: string | null } };
const key = (id: string) => `proxus:daily-close-presented:${id}`;

export function PendingDailyCloseDialog() {
  const [pending, setPending] = useState<Pending | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch(`${apiClientConfig.apiUrl}/api/daily-close/pending`);
        if (!response.ok) return;
        const value = (await response.json()) as { pending: Pending | null };
        const note = value.pending?.close.note?.trim();
        if (value.pending && note && sessionStorage.getItem(key(value.pending.close.id)) === null) {
          sessionStorage.setItem(key(value.pending.close.id), "true");
          setPending(value.pending);
        }
      } catch {}
    })();
  }, []);
  useEffect(() => {
    if (pending) button.current?.focus();
  }, [pending]);
  if (!pending) return null;
  const close = () => setPending(null);
  return (
    <div
      className="fixed inset-0 z-[200] grid place-items-center bg-slate-950/45 p-4 backdrop-blur-sm"
      onMouseDown={close}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="last-note-title"
        className="w-full max-w-md rounded-3xl border border-slate-700 bg-slate-900 p-6 shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Escape") close();
          if (event.key === "Tab") {
            event.preventDefault();
            button.current?.focus();
          }
        }}
      >
        <h2 id="last-note-title" className="text-2xl font-bold text-slate-100">
          La última vez dejaste esta nota
        </h2>
        <p className="mt-4 whitespace-pre-wrap text-slate-300">{pending.close.note}</p>
        <div className="mt-6 flex justify-end">
          <button
            ref={button}
            type="button"
            className="rounded-full bg-violet-500 px-5 py-2 font-semibold text-white hover:bg-violet-400"
            onClick={close}
          >
            Continuar
          </button>
        </div>
      </section>
    </div>
  );
}
