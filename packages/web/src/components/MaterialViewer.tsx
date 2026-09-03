import type { PageImage, PdfMaterial } from "@proxus/shared";
import { useEffect, useState } from "react";
import { streamMaterialPages } from "../domain/materials/stream.ts";

interface MaterialViewerProps {
  readonly materialId: string;
}

interface LoadedMaterial {
  readonly material: PdfMaterial;
  readonly pages: readonly PageImage[];
}

const loadedCache = new Map<string, LoadedMaterial>();

export function MaterialViewer({ materialId }: MaterialViewerProps) {
  const [material, setMaterial] = useState<PdfMaterial | null>(null);
  const [pages, setPages] = useState<readonly PageImage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const cached = loadedCache.get(materialId);
    if (cached !== undefined) {
      setMaterial(cached.material);
      setPages(cached.pages);
      setError(null);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    setMaterial(null);
    setPages([]);
    setError(null);
    setIsLoading(true);

    const load = async () => {
      let started: PdfMaterial | null = null;
      const received: PageImage[] = [];
      let completed = false;

      try {
        for await (const event of streamMaterialPages(materialId, controller.signal)) {
          if (event.type === "start") {
            started = event.material;
            setMaterial(event.material);
          } else if (event.type === "page") {
            received.push(event.page);
            setPages([...received]);
          } else {
            completed = true;
          }
        }

        if (!completed || started === null) {
          throw new Error("The pages stream ended before rendering finished");
        }

        loadedCache.set(materialId, { material: started, pages: received });
      } catch (cause) {
        if (controller.signal.aborted) {
          return;
        }
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    };

    void load();
    return () => controller.abort();
  }, [materialId]);

  const pageCount = material?.pageCount ?? 0;
  const percent = pageCount > 0 ? Math.min(100, Math.round((pages.length / pageCount) * 100)) : 0;
  const hasContent = material !== null || pages.length > 0;

  return (
    <main className="h-screen min-w-0 overflow-y-auto bg-slate-950/60 p-6 max-md:h-auto max-md:max-h-none">
      {error !== null && !hasContent
        ? (
            <div className="grid h-full place-items-center">
              <p className="text-red-200">{error}</p>
            </div>
          )
        : (
            <div className="mx-auto max-w-4xl space-y-4">
              {material === null
                ? (
                    <div className="grid place-items-center rounded-2xl border border-slate-800 bg-slate-900 p-8">
                      <p className="text-slate-400">Loading PDF…</p>
                    </div>
                  )
                : (
                    <header className="sticky top-0 z-10 rounded-2xl border border-slate-800 bg-slate-900/95 p-4 backdrop-blur">
                      <div className="flex items-baseline justify-between gap-4">
                        <h2 className="font-bold text-slate-100 text-xl">{material.title}</h2>
                        {isLoading
                          ? <span className="text-sky-300 text-sm tabular-nums">{percent}%</span>
                          : <span className="text-slate-400 text-sm">{pages.length} pages</span>}
                      </div>
                      {isLoading && (
                        <>
                          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-sky-400 to-indigo-500 transition-[width] duration-300 ease-out"
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                          <p className="mt-2 text-slate-400 text-sm">
                            Rendering {pages.length} of {pageCount} pages…
                          </p>
                        </>
                      )}
                      {error !== null && <p className="mt-2 text-red-200 text-sm">{error}</p>}
                    </header>
                  )}
              {pages.map((page) => (
                <div key={page.page} className="overflow-hidden rounded-2xl border border-slate-800 bg-white shadow-lg">
                  <img
                    src={page.data}
                    alt={`Page ${page.page}`}
                    className="w-full"
                  />
                </div>
              ))}
            </div>
          )}
    </main>
  );
}
