import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { MaterialUploadOutcome, PdfMaterial, TopicSummary } from "@proxus/shared";
import * as AsyncResult from "effect/unstable/reactivity/AsyncResult";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { apiClientConfig } from "../api-client/config.ts";
import { materialsQuery } from "../domain/materials/atoms.ts";
import { studyPhases } from "../domain/phases.ts";
import { topicsQuery } from "../domain/topics/atoms.ts";

type Upload = {
  requestId: string;
  file: File;
  status: "uploading" | "ready" | "error";
  message: string;
};
type GeneratedPhases = Record<string, number[]>;
const generatedKey = "proxus:generated-phases";
const expandedKey = "proxus:expanded-topics";
const readExpanded = (selectedTopicId: string | null): string[] => {
  try {
    const value = JSON.parse(localStorage.getItem(expandedKey) ?? "[]");
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string")
      : selectedTopicId === null
        ? []
        : [selectedTopicId];
  } catch {
    return selectedTopicId === null ? [] : [selectedTopicId];
  }
};
const readGenerated = (): GeneratedPhases => {
  try {
    return JSON.parse(localStorage.getItem(generatedKey) ?? "{}");
  } catch {
    return {};
  }
};

export function Sidebar({
  selectedTopicId,
  selectedPhase,
  onSelectPhase,
  onMaterialRemoved,
  onFinalExam,
}: {
  selectedTopicId: string | null;
  selectedPhase: number;
  onSelectPhase: (id: string, phase: number) => void;
  onMaterialRemoved: (topicIds: readonly string[]) => void;
  onFinalExam: () => void;
}) {
  const materials = useAtomValue(materialsQuery),
    topics = useAtomValue(topicsQuery);
  const refreshMaterials = useAtomRefresh(materialsQuery),
    refreshTopics = useAtomRefresh(topicsQuery),
    input = useRef<HTMLInputElement>(null);
  const [uploads, setUploads] = useState<Upload[]>([]),
    [expanded, setExpanded] = useState<string[]>(() => readExpanded(selectedTopicId)),
    [generated, setGenerated] = useState<GeneratedPhases>(readGenerated);
  const [menuMaterialId, setMenuMaterialId] = useState<string | null>(null),
    [confirmMaterial, setConfirmMaterial] = useState<PdfMaterial | null>(null),
    [deleting, setDeleting] = useState(false),
    [deleteError, setDeleteError] = useState("");
  const cancelDelete = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    localStorage.setItem(expandedKey, JSON.stringify(expanded));
  }, [expanded]);
  useEffect(() => {
    localStorage.setItem(generatedKey, JSON.stringify(generated));
  }, [generated]);
  useEffect(() => {
    if (confirmMaterial !== null) cancelDelete.current?.focus();
  }, [confirmMaterial]);
  const upload = async (file: File, requestId: string = crypto.randomUUID()) => {
    setUploads((current) => [
      ...current.filter((item) => item.requestId !== requestId),
      {
        requestId,
        file,
        status: "uploading",
        message: "Subiendo y preparando tema…",
      },
    ]);
    const body = new FormData();
    body.append("requestId", requestId);
    body.append("file", file);
    try {
      const response = await fetch(`${apiClientConfig.apiUrl}/api/materials/upload`, {
        method: "POST",
        body,
      });
      const data = (await response.json()) as {
        uploads?: MaterialUploadOutcome[];
        message?: string;
      };
      const result = data.uploads?.[0];
      const topic = result?.topic;
      if (!response.ok || result?.status !== "ready" || topic === null || topic === undefined)
        throw new Error(result?.message ?? data.message ?? "No se ha podido preparar el tema.");
      setUploads((current) =>
        current.map((item) =>
          item.requestId === requestId ? { ...item, status: "ready", message: "Listo" } : item,
        ),
      );
      refreshMaterials();
      refreshTopics();
      setExpanded((current) => (current.includes(topic.id) ? current : [...current, topic.id]));
      onSelectPhase(topic.id, 4);
    } catch (cause) {
      setUploads((current) =>
        current.map((item) =>
          item.requestId === requestId
            ? {
                ...item,
                status: "error",
                message: cause instanceof Error ? cause.message : String(cause),
              }
            : item,
        ),
      );
    }
  };
  const openPhase = (topicId: string, phase: number) => {
    setGenerated((current) => ({
      ...current,
      [topicId]: [...new Set([...(current[topicId] ?? []), phase])],
    }));
    onSelectPhase(topicId, phase);
  };
  const removeMaterial = async () => {
    if (confirmMaterial === null || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      const response = await fetch(
        `${apiClientConfig.apiUrl}/api/materials/${encodeURIComponent(confirmMaterial.id)}`,
        {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ requestId: crypto.randomUUID() }),
        },
      );
      const body = await response.text();
      const result =
        body.trim() === ""
          ? null
          : (JSON.parse(body) as {
              readonly topicIds?: readonly string[];
              readonly message?: string;
            });
      if (!response.ok || result?.topicIds === undefined)
        throw new Error(
          result?.message ?? "No se ha podido eliminar el material. Inténtalo de nuevo.",
        );
      const topicIds = result.topicIds;
      setGenerated((current) =>
        Object.fromEntries(
          Object.entries(current).filter(([topicId]) => !topicIds.includes(topicId)),
        ),
      );
      setExpanded((current) => current.filter((topicId) => !topicIds.includes(topicId)));
      onMaterialRemoved(topicIds);
      refreshMaterials();
      refreshTopics();
      setMenuMaterialId(null);
      setConfirmMaterial(null);
    } catch (cause) {
      setDeleteError(
        cause instanceof Error && cause.message.length > 0
          ? cause.message
          : "No se ha podido eliminar el material. Inténtalo de nuevo.",
      );
    } finally {
      setDeleting(false);
    }
  };
  return (
    <aside className="proxus-scroll h-screen w-full min-w-0 max-w-full overflow-y-auto overflow-x-hidden border-r border-slate-800 bg-slate-900/60 p-4 max-md:h-auto max-md:max-h-[48vh] max-md:border-r-0 max-md:border-b">
      <header className="mb-6 rounded-2xl bg-slate-950/60 p-4">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-violet-600 font-extrabold text-white">
            P
          </div>
          <div>
            <strong className="block text-slate-100">Proxus</strong>
            <span className="text-slate-400 text-sm">Tu espacio de estudio</span>
          </div>
        </div>
      </header>
      <section className="mb-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-bold text-slate-500 text-xs uppercase tracking-[.14em]">
            Materiales
          </h2>
          <button
            className="rounded-lg bg-violet-500 px-3 py-2 font-semibold text-sm text-white"
            type="button"
            onClick={() => input.current?.click()}
          >
            + Subir PDF
          </button>
        </div>
        <input
          ref={input}
          className="sr-only"
          type="file"
          accept="application/pdf,.pdf"
          multiple
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []).slice(0, 5);
            event.currentTarget.value = "";
            void (async () => {
              for (const file of files) await upload(file);
            })();
          }}
        />
        {uploads
          .filter((item) => item.status !== "ready")
          .map((item) => (
            <div
              className="mb-2 rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm"
              key={item.requestId}
            >
              <strong title={item.file.name} className="block min-w-0 truncate text-slate-100">
                {item.file.name}
              </strong>
              <span className={item.status === "error" ? "text-red-200" : "text-violet-200"}>
                {item.message}
              </span>
              {item.status === "error" && (
                <button
                  className="ml-2 underline"
                  type="button"
                  onClick={() => void upload(item.file, item.requestId)}
                >
                  Reintentar
                </button>
              )}
            </div>
          ))}
        <List
          value={materials}
          empty="Añade un PDF para crear tu primer tema."
          render={(value) => (
            <ul className="grid gap-2">
              {value.materials.map((material: PdfMaterial) => (
                <li
                  className="relative min-w-0 max-w-full rounded-xl border border-slate-800 bg-slate-900 p-4 pr-11"
                  key={material.id}
                >
                  <strong
                    title={material.fileName}
                    className="block w-full min-w-0 max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-slate-100 text-sm"
                  >
                    {material.fileName}
                  </strong>
                  <span className="mt-1 block text-emerald-200 text-sm">Listo</span>
                  <small className="mt-1 block text-slate-400">{material.pageCount} páginas</small>
                  <button
                    aria-label={`Opciones de ${material.fileName}`}
                    aria-expanded={menuMaterialId === material.id}
                    className="absolute right-2 top-2 grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400"
                    type="button"
                    onClick={() =>
                      setMenuMaterialId((current) => (current === material.id ? null : material.id))
                    }
                  >
                    ⋮
                  </button>
                  {menuMaterialId === material.id && (
                    <div
                      className="absolute right-2 top-11 z-20 min-w-44 rounded-xl border border-slate-700 bg-slate-900 p-1 shadow-xl"
                      role="menu"
                    >
                      <button
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-red-300 hover:bg-red-950/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-300"
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setConfirmMaterial(material);
                          setDeleteError("");
                          setMenuMaterialId(null);
                        }}
                      >
                        <TrashIcon />
                        Eliminar material…
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        />
      </section>
      <section>
        <h2 className="mb-3 font-bold text-slate-500 text-xs uppercase tracking-[.14em]">
          Temas de estudio
        </h2>
        <List
          value={topics}
          empty="Los temas aparecerán aquí."
          render={(value) => (
            <nav className="grid gap-2">
              {value.topics.map((topic: TopicSummary, index: number) => {
                const open = expanded.includes(topic.id);
                return (
                  <div
                    className="min-w-0 max-w-full rounded-2xl border border-slate-800 bg-slate-900 p-1.5"
                    key={topic.id}
                  >
                    <button
                      className={`flex w-full items-center gap-3 rounded-xl p-2.5 text-left ${open ? "bg-violet-950/30" : "hover:bg-slate-950/60"}`}
                      type="button"
                      onClick={() =>
                        setExpanded((current) =>
                          open ? current.filter((id) => id !== topic.id) : [...current, topic.id],
                        )
                      }
                    >
                      <span className="shrink-0 grid size-7 place-items-center rounded-lg bg-violet-600 font-bold text-white text-xs">
                        {index + 1}
                      </span>
                      <strong
                        title={topic.title}
                        className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-slate-100 text-sm"
                      >
                        {topic.title}
                      </strong>
                      <ChevronDownIcon open={open} />
                    </button>
                    {open && (
                      <div className="mt-1 grid gap-1 border-t border-slate-800 pt-1.5">
                        {studyPhases.map((phase) => {
                          const isGenerated = generated[topic.id]?.includes(phase.id) ?? false,
                            active = selectedTopicId === topic.id && selectedPhase === phase.id;
                          return (
                            <button
                              className={`flex items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors ${active ? "bg-violet-950/30 font-semibold text-violet-300" : isGenerated ? "text-slate-500 hover:bg-slate-950/60 hover:text-slate-200" : "bg-slate-950/60 text-slate-400 opacity-70 hover:opacity-100"}`}
                              key={phase.id}
                              type="button"
                              onClick={() => openPhase(topic.id, phase.id)}
                            >
                              <span>
                                {phase.id}. {phase.name}
                              </span>
                              {!isGenerated && (
                                <span className="inline-flex items-center gap-1 text-xs">
                                  <GenerateIcon />
                                  Generar
                                </span>
                              )}
                              {isGenerated && !active && <ReadyIcon />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
          )}
        />
        <button
          type="button"
          onClick={onFinalExam}
          className="final-exam-entry mt-4 w-full px-3 py-3"
          aria-label="Crear examen final"
        >
          <FinalExamIcon />
          <span>Crear examen final</span>
        </button>
      </section>
      {confirmMaterial !== null && (
        <div
          className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/70 p-4"
          role="presentation"
          onMouseDown={() => !deleting && setConfirmMaterial(null)}
        >
          <section
            aria-labelledby="delete-material-title"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl"
            role="dialog"
            onMouseDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !deleting) setConfirmMaterial(null);
            }}
          >
            <h2 id="delete-material-title" className="font-semibold text-xl text-slate-100">
              ¿Eliminar «{confirmMaterial.fileName}»?
            </h2>
            <p className="mt-3 text-slate-300">
              Se eliminarán el PDF, sus temas y todo el estudio asociado: resúmenes, ejercicios,
              conversaciones de Sócrates y progreso. Los demás materiales se conservarán.
            </p>
            <p className="mt-3 font-semibold text-slate-100">Esta acción no se puede deshacer.</p>
            {deleteError && (
              <p
                className="mt-4 rounded-xl border border-red-800 bg-red-950/30 p-3 text-red-200"
                role="alert"
              >
                {deleteError}
              </p>
            )}
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button
                ref={cancelDelete}
                type="button"
                disabled={deleting}
                className="rounded-full border border-slate-600 px-4 py-2 text-slate-100 disabled:opacity-50"
                onClick={() => setConfirmMaterial(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                className="rounded-full bg-red-500 px-4 py-2 font-semibold text-white disabled:opacity-50"
                onClick={() => void removeMaterial()}
              >
                {deleting ? "Eliminando…" : "Eliminar material y progreso"}
              </button>
            </div>
          </section>
        </div>
      )}
    </aside>
  );
}
function GenerateIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-3.5"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path strokeLinecap="round" d="M12 5v14m-7-7h14" />
    </svg>
  );
}
function ChevronDownIcon({ open }: { readonly open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className={`size-[18px] shrink-0 text-slate-400 transition-transform duration-150 ease-out ${open ? "rotate-180" : ""}`}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.75"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
    </svg>
  );
}
function ReadyIcon() {
  return (
    <svg
      aria-label="Lista"
      className="size-4 text-emerald-200"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="m5 12 4 4L19 6" />
    </svg>
  );
}
function TrashIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-4"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4 7h16m-10 4v6m4-6v6M9 7l1-3h4l1 3m-8 0 1 13h8l1-13"
      />
    </svg>
  );
}
function FinalExamIcon() {
  return (
    <svg aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M6 3h8l4 4v7M14 3v5h5M6 3v13h6M8.5 8h3M8.5 11h5"
      />
      <path
        fill="currentColor"
        stroke="none"
        d="m16.4 14 .8 2.1 2.3.1-1.8 1.4.6 2.2-1.9-1.2-1.9 1.2.6-2.2-1.8-1.4 2.3-.1.8-2.1Z"
      />
    </svg>
  );
}
function List({
  value,
  empty,
  render,
}: {
  value: ReturnType<typeof useAtomValue>;
  empty: string;
  render: (value: any) => ReactNode;
}) {
  return AsyncResult.matchWithError(value as any, {
    onInitial: () => <p className="text-slate-400 text-sm">Cargando…</p>,
    onError: () => <p className="text-red-200 text-sm">No se ha podido cargar.</p>,
    onDefect: () => <p className="text-red-200 text-sm">No se ha podido cargar.</p>,
    onSuccess: ({ value }: any) =>
      ("materials" in value ? value.materials.length : value.topics.length) === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-800 p-3 text-slate-400 text-sm">
          {empty}
        </p>
      ) : (
        <>{render(value)}</>
      ),
  });
}
