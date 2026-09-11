import { useEffect, useRef } from "react";
export function PhaseInfo({
  label,
  description,
  tone,
}: {
  readonly label: string;
  readonly description: string;
  readonly tone: "violet" | "indigo" | "sky";
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (ref.current?.open && !ref.current.contains(event.target as Node))
        ref.current.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") ref.current?.removeAttribute("open");
    };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  const accent =
    tone === "violet"
      ? "text-violet-300 hover:border-violet-400 hover:text-violet-300"
      : tone === "indigo"
        ? "text-indigo-300 hover:border-indigo-300 hover:text-indigo-300"
        : "text-sky-300 hover:border-sky-400 hover:text-sky-300";
  return (
    <div className="flex items-center gap-2">
      <p className={`font-bold text-xs uppercase tracking-widest ${accent.split(" ")[0]}`}>
        {label}
      </p>
      <details ref={ref} className="group relative">
        <summary
          aria-label={`Cómo funciona ${label}`}
          className={`grid size-7 cursor-pointer list-none place-items-center text-slate-400 transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 ${accent}`}
        >
          <svg
            aria-hidden="true"
            className="size-4"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="1.45"
          >
            <circle cx="12" cy="12" r="9.25" />
            <circle cx="12.6" cy="7.3" r="1.35" fill="currentColor" stroke="none" />
            <path
              fill="currentColor"
              stroke="none"
              d="M9.2 10.65 14.55 10l-2.25 6.9c-.28.86-.06 1.29.45 1.29.76 0 1.48-.76 2.18-1.95l1.02.65c-1.16 2.04-2.56 3.07-4.24 3.07-1.83 0-2.64-1.17-2.03-3.05l1.7-5.2c.24-.74-.27-1.06-2.12-.72Z"
            />
          </svg>
        </summary>
        <p className="absolute left-0 top-9 z-10 w-72 rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm leading-5 text-slate-200 shadow-lg">
          {description}
        </p>
      </details>
    </div>
  );
}
