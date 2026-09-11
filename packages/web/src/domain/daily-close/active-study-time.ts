import { useCallback, useEffect, useRef, useState } from "react";

type Stored = { readonly day: string; readonly seconds: number };
const storageKey = "proxus:active-study-time";
const leaderKey = "proxus:active-study-time-leader";
const localDay = () =>
  new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const read = (): Stored => {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "null") as Stored | null;
    return value?.day === localDay() && Number.isFinite(value.seconds)
      ? value
      : { day: localDay(), seconds: 0 };
  } catch {
    return { day: localDay(), seconds: 0 };
  }
};

/** Deliberately stores only a daily aggregate, not a second history of answers. */
export function useActiveStudyTime(visible: boolean, paused: boolean) {
  const [stored, setStored] = useState<Stored>(read);
  const current = useRef(stored),
    interaction = useRef(Date.now()),
    tabId = useRef(crypto.randomUUID());
  const persist = useCallback((value: Stored) => {
    current.current = value;
    setStored(value);
    localStorage.setItem(storageKey, JSON.stringify(value));
  }, []);
  useEffect(() => {
    const noteInteraction = () => {
      interaction.current = Date.now();
    };
    const tick = () => {
      if (
        !visible ||
        paused ||
        document.hidden ||
        !document.hasFocus() ||
        Date.now() - interaction.current > 300_000
      )
        return;
      // A short-lived leader is enough to avoid adding the same second in two tabs.
      const now = Date.now();
      try {
        const leader = JSON.parse(localStorage.getItem(leaderKey) ?? "null") as {
          id?: string;
          updatedAt?: number;
        } | null;
        if (
          leader?.id !== tabId.current &&
          typeof leader?.updatedAt === "number" &&
          now - leader.updatedAt < 2_500
        )
          return;
        localStorage.setItem(leaderKey, JSON.stringify({ id: tabId.current, updatedAt: now }));
        if (
          (
            JSON.parse(localStorage.getItem(leaderKey) ?? "null") as {
              id?: string;
            }
          ).id !== tabId.current
        )
          return;
      } catch {
        return;
      }
      const day = localDay();
      const previous = current.current;
      persist({
        day,
        seconds: (previous.day === day ? previous.seconds : 0) + 1,
      });
    };
    window.addEventListener("pointerdown", noteInteraction, { passive: true });
    window.addEventListener("keydown", noteInteraction);
    window.addEventListener("focus", noteInteraction);
    const interval = window.setInterval(tick, 1_000);
    const backup = window.setInterval(() => persist(current.current), 30_000);
    return () => {
      window.clearInterval(interval);
      window.clearInterval(backup);
      window.removeEventListener("pointerdown", noteInteraction);
      window.removeEventListener("keydown", noteInteraction);
      window.removeEventListener("focus", noteInteraction);
    };
  }, [paused, persist, visible]);
  return {
    day: stored.day,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    activeSeconds: stored.seconds,
  };
}
