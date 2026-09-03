import { useAtomSet, useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/unstable/reactivity/AsyncResult";
import { useState } from "react";
import { deleteArtifactAction, artifactsQuery } from "../domain/artifacts/atoms.ts";
import { materialsQuery, materialDirectoriesQuery } from "../domain/materials/atoms.ts";
import { type MaterialDirectory, type PdfMaterial } from "@proxus/shared";

interface SidebarProps {
  readonly selectedArtifactId: string | null;
  readonly selectedMaterialId: string | null;
  readonly onSelectArtifact: (artifactId: string) => void;
  readonly onSelectMaterial: (materialId: string) => void;
  readonly onOpenChat: () => void;
  readonly onOpenMaterialManager: () => void;
  readonly onArtifactDeleted: (artifactId: string) => void;
}

export function Sidebar({ selectedArtifactId, selectedMaterialId, onSelectArtifact, onSelectMaterial, onOpenChat, onOpenMaterialManager, onArtifactDeleted }: SidebarProps) {
  const artifacts = useAtomValue(artifactsQuery);
  const materials = useAtomValue(materialsQuery);
  const directories = useAtomValue(materialDirectoriesQuery);
  const deleteArtifact = useAtomSet(deleteArtifactAction, { mode: "promise" });
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const tutorClosed = selectedArtifactId !== null || selectedMaterialId !== null;

  const handleDelete = async (id: string) => {
    try {
      await deleteArtifact(id);
      setConfirmDeleteId(null);
      onArtifactDeleted(id);
    } catch {
      // ignore
    }
  };

  const materialsList = AsyncResult.matchWithError(materials, {
    onInitial: () => [] as readonly PdfMaterial[],
    onError: () => [] as readonly PdfMaterial[],
    onDefect: () => [] as readonly PdfMaterial[],
    onSuccess: ({ value }) => value.materials
  });

  const directoriesList = AsyncResult.matchWithError(directories, {
    onInitial: () => [] as readonly MaterialDirectory[],
    onError: () => [] as readonly MaterialDirectory[],
    onDefect: () => [] as readonly MaterialDirectory[],
    onSuccess: ({ value }) => value.directories
  });

  const getChildDirs = (dirPath: string): readonly MaterialDirectory[] =>
    directoriesList.filter((d) => {
      if (dirPath === "") {
        return !d.path.includes("/");
      }
      return d.path.startsWith(`${dirPath}/`) && !d.path.slice(dirPath.length + 1).includes("/");
    });

  const getMaterialsInDir = (dirPath: string): readonly PdfMaterial[] =>
    materialsList.filter((m) => m.directory === dirPath);

  function DirectoryTree({ currentPath }: { currentPath?: string }) {
    const childDirs = getChildDirs(currentPath ?? "");
    const dirMaterials = getMaterialsInDir(currentPath ?? "");

    return (
      <ul className="grid gap-0.5">
        {dirMaterials.map((material) => (
          <li key={material.id}>
            <button
              className={`w-full text-left rounded-lg px-3 py-1.5 text-sm transition ${
                selectedMaterialId === material.id
                  ? "border border-sky-500 bg-sky-950/40 text-sky-200"
                  : "text-slate-300 hover:bg-slate-800"
              }`}
              type="button"
              onClick={() => onSelectMaterial(material.id)}
            >
              {material.title}
            </button>
          </li>
        ))}
        {childDirs.map((dir) => (
          <li key={dir.path}>
            <details className="group">
              <summary className="cursor-pointer px-3 py-1.5 text-sm text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded-lg marker:text-sky-400">
                {dir.name}
              </summary>
              <DirectoryTree currentPath={dir.path} />
            </details>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <aside className="flex h-screen flex-col border-slate-800 border-r bg-slate-950 max-md:h-auto max-md:max-h-[45vh] max-md:border-r-0 max-md:border-b">
      <div className="flex-1 overflow-y-auto p-5">
        <button
          className="mb-8 flex w-full items-center gap-3 text-left"
          type="button"
          onClick={onOpenChat}
        >
          <div className="grid size-10 place-items-center rounded-2xl bg-gradient-to-br from-sky-400 to-indigo-500 font-extrabold text-white">
            P
          </div>
          <div>
            <strong className="block text-slate-100">Proxus Tutor</strong>
            <span className="block text-slate-400 text-sm">Academic assistant</span>
          </div>
        </button>

        <section className="mb-6">
          <div className="flex items-center justify-between gap-4 mb-3">
            <h2 className="font-semibold text-slate-300 text-sm uppercase tracking-widest">Directories</h2>
            <button
              className="rounded-lg bg-slate-800 px-2 py-1 text-slate-400 text-xs hover:bg-slate-700 hover:text-slate-300"
              type="button"
              onClick={onOpenMaterialManager}
            >
              Manage
            </button>
          </div>
          {AsyncResult.matchWithError(materials, {
            onInitial: () => <p className="text-slate-400 text-sm">Loading materials…</p>,
            onError: () => <p className="text-slate-400 text-sm">Failed to load materials.</p>,
            onDefect: () => <p className="text-slate-400 text-sm">Failed to load materials.</p>,
            onSuccess: () => (
              <DirectoryTree />
            )
          })}
        </section>

        <section className="mb-6">
          <div className="mb-3 flex items-center justify-between gap-4">
            <h2 className="font-semibold text-slate-300 text-sm uppercase tracking-widest">Artifacts</h2>
          </div>
          {AsyncResult.matchWithError(artifacts, {
            onInitial: () => <p className="text-slate-400">Loading artifacts…</p>,
            onError: (error) => <p className="text-red-200">{String(error)}</p>,
            onDefect: (defect) => <p className="text-red-200">{String(defect)}</p>,
            onSuccess: ({ value }) => value.artifacts.length === 0
              ? <p className="text-slate-400">No notes, quizzes, or tests yet.</p>
              : (
                  <details className="rounded-2xl border border-slate-800 bg-slate-900">
                    <summary className="cursor-pointer px-4 py-3 font-medium text-slate-100 marker:text-sky-400">
                      {value.artifacts.length} artifact{value.artifacts.length === 1 ? "" : "s"}
                    </summary>
                    <ul className="grid gap-2 border-slate-800 border-t p-3">
                      {value.artifacts.map((artifact) => (
                        <li key={artifact.id}>
                          {confirmDeleteId === artifact.id
                            ? (
                                <div className="rounded-xl border border-red-800 bg-red-950/50 p-3">
                                  <p className="mb-2 text-red-200 text-sm">Delete "{artifact.title}"?</p>
                                  <div className="flex gap-2">
                                    <button
                                      className="rounded-lg bg-red-600 px-3 py-1 font-medium text-white text-xs hover:bg-red-500"
                                      type="button"
                                      onClick={() => void handleDelete(artifact.id)}
                                    >
                                      Yes, delete
                                    </button>
                                    <button
                                      className="rounded-lg border border-slate-600 px-3 py-1 text-slate-300 text-xs hover:border-slate-500"
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              )
                            : (
                                <div
                                  className={`flex items-start gap-2 rounded-xl p-3 transition ${
                                    selectedArtifactId === artifact.id
                                      ? "border border-sky-500 bg-sky-950/40"
                                      : "border border-transparent bg-slate-950/70 hover:border-sky-500 hover:bg-slate-950"
                                  }`}
                                >
                                  <button
                                    className="flex-1 text-left"
                                    type="button"
                                    onClick={() => onSelectArtifact(artifact.id)}
                                  >
                                    <strong className="block text-slate-100">{artifact.title}</strong>
                                    <span className="mt-1 block text-slate-400 text-sm capitalize">{artifact.kind}</span>
                                  </button>
                                  <button
                                    className="mt-0.5 rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-red-950/50 hover:text-red-400"
                                    type="button"
                                    onClick={() => setConfirmDeleteId(artifact.id)}
                                    title="Delete artifact"
                                  >
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
                                  </button>
                                </div>
                              )}
                        </li>
                      ))}
                    </ul>
                  </details>
                )
          })}
        </section>
        </div>

      {tutorClosed && (
        <div className="flex justify-end border-slate-800 border-t p-4">
          <button
            className="grid size-12 place-items-center rounded-full bg-sky-500 text-white shadow-lg transition-all hover:bg-sky-400 hover:shadow-xl"
            type="button"
            onClick={onOpenChat}
            title="Open Academic Tutor"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
          </button>
        </div>
      )}
    </aside>
  );
}
