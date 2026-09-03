import { useAtomSet, useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/unstable/reactivity/AsyncResult";
import { useState } from "react";
import { apiClientConfig } from "../api-client/config.ts";
import {
  createDirectoryAction,
  deleteMaterialAction,
  materialDirectoriesQuery,
  materialsQuery,
  moveMaterialAction,
  renameMaterialAction
} from "../domain/materials/atoms.ts";

interface MaterialManagerProps {
  readonly onSelectMaterial: (materialId: string) => void;
}

export function MaterialManager({ onSelectMaterial }: MaterialManagerProps) {
  const materials = useAtomValue(materialsQuery);
  const directories = useAtomValue(materialDirectoriesQuery);
  const renameMaterial = useAtomSet(renameMaterialAction, { mode: "promise" });
  const deleteMaterial = useAtomSet(deleteMaterialAction, { mode: "promise" });
  const createDirectory = useAtomSet(createDirectoryAction, { mode: "promise" });
  const moveMaterial = useAtomSet(moveMaterialAction, { mode: "promise" });

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [newDirName, setNewDirName] = useState("");
  const [showNewDir, setShowNewDir] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [currentDir, setCurrentDir] = useState("");

  const handleUpload = async (files: FileList | null) => {
    if (files === null || files.length === 0) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("directory", currentDir);
        await fetch(`${apiClientConfig.apiUrl}/api/materials/upload`, {
          method: "POST",
          body: formData
        });
      }
    } finally {
      setUploading(false);
    }
  };

  const handleRename = async (id: string) => {
    if (renameValue.trim().length === 0) return;
    try {
      await renameMaterial({ id, title: renameValue.trim() });
    } catch {
      // ignore
    }
    setRenamingId(null);
    setRenameValue("");
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteMaterial(id);
    } catch {
      // ignore
    }
    setConfirmDeleteId(null);
  };

  const handleCreateDir = async () => {
    if (newDirName.trim().length === 0) return;
    const dirPath = currentDir === "" ? newDirName.trim() : `${currentDir}/${newDirName.trim()}`;
    try {
      await createDirectory(dirPath);
    } catch {
      // ignore
    }
    setNewDirName("");
    setShowNewDir(false);
  };

  const handleMove = async (id: string, directory: string) => {
    try {
      await moveMaterial({ id, directory });
    } catch {
      // ignore
    }
    setMovingId(null);
  };

  const materialsList = AsyncResult.matchWithError(materials, {
    onInitial: () => [] as readonly import("@proxus/shared").PdfMaterial[],
    onError: () => [] as readonly import("@proxus/shared").PdfMaterial[],
    onDefect: () => [] as readonly import("@proxus/shared").PdfMaterial[],
    onSuccess: ({ value }) => value.materials
  });

  const directoriesList = AsyncResult.matchWithError(directories, {
    onInitial: () => [] as readonly import("@proxus/shared").MaterialDirectory[],
    onError: () => [] as readonly import("@proxus/shared").MaterialDirectory[],
    onDefect: () => [] as readonly import("@proxus/shared").MaterialDirectory[],
    onSuccess: ({ value }) => value.directories
  });

  const filteredMaterials = materialsList.filter((m) => m.directory === currentDir);
  const childDirectories = directoriesList.filter((d) => {
    if (currentDir === "") {
      return !d.path.includes("/");
    }
    return d.path.startsWith(`${currentDir}/`) && !d.path.slice(currentDir.length + 1).includes("/");
  });

  const breadcrumbs = currentDir === "" ? [] : currentDir.split("/");

  return (
    <main className="h-screen min-w-0 overflow-y-auto bg-slate-950/60 p-6 max-md:h-auto max-md:max-h-none">
      <div className="mx-auto max-w-4xl space-y-6">
        <header>
          <h1 className="font-bold text-slate-100 text-xl">Materials Manager</h1>
        </header>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button
            className={`rounded-lg px-2 py-1 ${currentDir === "" ? "bg-sky-600 text-white" : "text-sky-400 hover:text-sky-300"}`}
            type="button"
            onClick={() => setCurrentDir("")}
          >
            Root
          </button>
          {breadcrumbs.map((crumb, index) => {
            const path = breadcrumbs.slice(0, index + 1).join("/");
            return (
              <span key={path} className="flex items-center gap-2">
                <span className="text-slate-600">/</span>
                <button
                  className={`rounded-lg px-2 py-1 ${path === currentDir ? "bg-sky-600 text-white" : "text-sky-400 hover:text-sky-300"}`}
                  type="button"
                  onClick={() => setCurrentDir(path)}
                >
                  {crumb}
                </button>
              </span>
            );
          })}
        </div>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="mb-3 font-semibold text-slate-300 text-sm uppercase tracking-widest">Upload to {currentDir || "Root"}</h2>
          <label className="cursor-pointer rounded-xl bg-sky-600 px-4 py-2 font-medium text-sm text-white hover:bg-sky-500 inline-block">
            {uploading ? "Uploading..." : "Choose PDF files"}
            <input
              className="hidden"
              type="file"
              accept=".pdf"
              multiple
              onChange={(e) => { void handleUpload(e.target.files); e.target.value = ""; }}
            />
          </label>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold text-slate-300 text-sm uppercase tracking-widest">Directories</h2>
            {showNewDir
              ? (
                  <div className="flex items-center gap-2">
                    <input
                      className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 text-slate-200 text-sm"
                      type="text"
                      placeholder="Directory name"
                      value={newDirName}
                      onChange={(e) => setNewDirName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { void handleCreateDir(); } if (e.key === "Escape") { setShowNewDir(false); } }}
                      autoFocus
                    />
                    <button
                      className="rounded-lg bg-sky-600 px-3 py-1 text-sm text-white hover:bg-sky-500"
                      type="button"
                      onClick={() => { void handleCreateDir(); }}
                    >
                      Create
                    </button>
                    <button
                      className="rounded-lg border border-slate-600 px-3 py-1 text-sm text-slate-400 hover:border-slate-500"
                      type="button"
                      onClick={() => { setShowNewDir(false); setNewDirName(""); }}
                    >
                      Cancel
                    </button>
                  </div>
                )
              : (
                  <button
                    className="rounded-lg bg-slate-800 px-3 py-1 text-slate-300 text-sm hover:bg-slate-700"
                    type="button"
                    onClick={() => setShowNewDir(true)}
                  >
                    New directory
                  </button>
                )}
          </div>
          {childDirectories.length === 0
            ? <p className="text-slate-500 text-sm">No subdirectories.</p>
            : (
                <ul className="grid gap-2">
                  {childDirectories.map((dir) => (
                    <li key={dir.path}>
                      <button
                        className="flex w-full items-center gap-2 rounded-xl bg-slate-950/70 p-3 text-left transition hover:bg-slate-950"
                        type="button"
                        onClick={() => setCurrentDir(dir.path)}
                      >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-sky-400"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
                        <span className="font-medium text-slate-200">{dir.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="mb-3 font-semibold text-slate-300 text-sm uppercase tracking-widest">
            Files ({filteredMaterials.length})
          </h2>
          {filteredMaterials.length === 0
            ? <p className="text-slate-500 text-sm">No PDF files in this directory.</p>
            : (
                <ul className="grid gap-2">
                  {filteredMaterials.map((material) => (
                    <li key={material.id}>
                      {confirmDeleteId === material.id
                        ? (
                            <div className="rounded-xl border border-red-800 bg-red-950/50 p-3">
                              <p className="mb-2 text-red-200 text-sm">Delete &quot;{material.title}&quot;?</p>
                              <div className="flex gap-2">
                                <button
                                  className="rounded-lg bg-red-600 px-3 py-1 font-medium text-white text-xs hover:bg-red-500"
                                  type="button"
                                  onClick={() => { void handleDelete(material.id); }}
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
                        : renamingId === material.id
                          ? (
                              <div className="flex items-center gap-2 rounded-xl bg-slate-950/70 p-3">
                                <input
                                  className="flex-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 text-slate-200 text-sm"
                                  type="text"
                                  value={renameValue}
                                  onChange={(e) => setRenameValue(e.target.value)}
                                  onKeyDown={(e) => { if (e.key === "Enter") { void handleRename(material.id); } if (e.key === "Escape") { setRenamingId(null); } }}
                                  autoFocus
                                />
                                <button
                                  className="rounded-lg bg-sky-600 px-3 py-1 text-sm text-white hover:bg-sky-500"
                                  type="button"
                                  onClick={() => { void handleRename(material.id); }}
                                >
                                  Save
                                </button>
                                <button
                                  className="rounded-lg border border-slate-600 px-3 py-1 text-sm text-slate-400 hover:border-slate-500"
                                  type="button"
                                  onClick={() => setRenamingId(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            )
                          : movingId === material.id
                            ? (
                                <div className="rounded-xl bg-slate-950/70 p-3">
                                  <p className="mb-2 text-slate-300 text-sm">Move &quot;{material.title}&quot; to:</p>
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      className="rounded-lg bg-slate-800 px-3 py-1 text-sm text-slate-300 hover:bg-slate-700"
                                      type="button"
                                      onClick={() => { void handleMove(material.id, ""); }}
                                    >
                                      Root
                                    </button>
                                    {directoriesList.filter((d) => d.path !== currentDir).map((d) => (
                                      <button
                                        key={d.path}
                                        className="rounded-lg bg-slate-800 px-3 py-1 text-sm text-slate-300 hover:bg-slate-700"
                                        type="button"
                                        onClick={() => { void handleMove(material.id, d.path); }}
                                      >
                                        {d.path}
                                      </button>
                                    ))}
                                    <button
                                      className="rounded-lg border border-slate-600 px-3 py-1 text-sm text-slate-400 hover:border-slate-500"
                                      type="button"
                                      onClick={() => setMovingId(null)}
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              )
                            : (
                                <div className="flex items-start gap-2 rounded-xl bg-slate-950/70 p-3">
                                  <button
                                    className="flex-1 text-left"
                                    type="button"
                                    onClick={() => onSelectMaterial(material.id)}
                                  >
                                    <strong className="block text-slate-100">{material.title}</strong>
                                    <span className="mt-1 block text-slate-400 text-sm">
                                      {material.pageCount} pages · {material.fileName}
                                    </span>
                                  </button>
                                  <div className="flex gap-1">
                                    <a
                                      className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-sky-950/50 hover:text-sky-400"
                                      href={`${apiClientConfig.apiUrl}/api/materials/${encodeURIComponent(material.id)}/download`}
                                      download={material.fileName}
                                      title="Download"
                                    >
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                    </a>
                                    <button
                                      className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-sky-950/50 hover:text-sky-400"
                                      type="button"
                                      onClick={() => { setRenamingId(material.id); setRenameValue(material.title); }}
                                      title="Rename"
                                    >
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                                    </button>
                                    <button
                                      className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-sky-950/50 hover:text-sky-400"
                                      type="button"
                                      onClick={() => setMovingId(material.id)}
                                      title="Move"
                                    >
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
                                    </button>
                                    <button
                                      className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-red-950/50 hover:text-red-400"
                                      type="button"
                                      onClick={() => setConfirmDeleteId(material.id)}
                                      title="Delete"
                                    >
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
                                    </button>
                                  </div>
                                </div>
                              )}
                    </li>
                  ))}
                </ul>
              )}
        </section>
      </div>
    </main>
  );
}
