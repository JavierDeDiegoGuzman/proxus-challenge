import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

export function useAutoResizeTextarea(value: string, maxHeight = 192) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const resize = useCallback(() => {
    const textarea = ref.current;
    if (textarea === null) return;

    textarea.style.height = "auto";
    const height = Math.min(textarea.scrollHeight, maxHeight);
    textarea.style.height = `${height}px`;
    textarea.style.overflowY = textarea.scrollHeight > maxHeight ? "auto" : "hidden";
  }, [maxHeight]);

  useLayoutEffect(resize, [resize, value]);

  useEffect(() => {
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [resize]);

  return ref;
}
