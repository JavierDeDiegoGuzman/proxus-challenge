import {
  useAtomSet,
  useAtomValue
} from "@effect/atom-react";
import { MAX_PDF_UPLOAD_SIZE } from "@proxus/shared";
import * as AsyncResult from "effect/unstable/reactivity/AsyncResult";
import {
  type ChangeEvent,
  type DragEvent,
  useRef,
  useState
} from "react";
import { artifactsQuery } from "../domain/artifacts/atoms.ts";
import {
  materialsQuery,
  removeMaterialAction,
  uploadMaterialAction
} from "../domain/materials/atoms.ts";

interface SidebarProps {
  readonly selectedArtifactId: string | null;
  readonly onSelectArtifact: (
    artifactId: string
  ) => void;
}

interface DeleteError {
  readonly materialId: string;
  readonly message: string;
}

const fileToBase64 = (
  file: File
): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onerror = () => {
      reject(
        new Error("The PDF could not be read.")
      );
    };

    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(
          new Error("The PDF could not be read.")
        );
        return;
      }

      const separatorPosition =
        reader.result.indexOf(",");

      if (separatorPosition === -1) {
        reject(
          new Error("The PDF content is invalid.")
        );
        return;
      }

      resolve(
        reader.result.slice(separatorPosition + 1)
      );
    };

    reader.readAsDataURL(file);
  });

const errorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
};

const readableTitle = (title: string): string => {
  const text = title
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (text.length === 0) {
    return "Untitled material";
  }

  return text.charAt(0).toUpperCase() + text.slice(1);
};

export function Sidebar({
  selectedArtifactId,
  onSelectArtifact
}: SidebarProps) {
  const materials = useAtomValue(materialsQuery);
  const artifacts = useAtomValue(artifactsQuery);

  const uploadMaterial = useAtomSet(
    uploadMaterialAction,
    { mode: "promise" }
  );

  const removeMaterial = useAtomSet(
    removeMaterialAction,
    { mode: "promise" }
  );

  const fileInputRef =
    useRef<HTMLInputElement>(null);

  const [isDragging, setIsDragging] =
    useState(false);

  const [isUploading, setIsUploading] =
    useState(false);

  const [uploadError, setUploadError] =
    useState<string>();

  const [uploadSuccess, setUploadSuccess] =
    useState<string>();

  const [
    confirmingDeleteId,
    setConfirmingDeleteId
  ] = useState<string>();

  const [
    deletingMaterialId,
    setDeletingMaterialId
  ] = useState<string>();

  const [deleteError, setDeleteError] =
    useState<DeleteError>();

  const uploadPdf = async (
    file: File
  ): Promise<void> => {
    if (isUploading) {
      return;
    }

    setUploadError(undefined);
    setUploadSuccess(undefined);

    const hasPdfExtension =
      file.name.toLowerCase().endsWith(".pdf");

    const hasPdfMediaType =
      file.type === "" ||
      file.type === "application/pdf";

    if (!hasPdfExtension || !hasPdfMediaType) {
      setUploadError(
        "Select a valid PDF file."
      );
      return;
    }

    if (file.size === 0) {
      setUploadError(
        "The selected PDF is empty."
      );
      return;
    }

    if (file.size > MAX_PDF_UPLOAD_SIZE) {
      setUploadError(
        "The PDF cannot exceed 10 MB."
      );
      return;
    }

    setIsUploading(true);

    try {
      const contentBase64 =
        await fileToBase64(file);

      await uploadMaterial({
        fileName: file.name,
        mediaType: "application/pdf",
        contentBase64
      });

      setUploadSuccess(
        `${file.name} was uploaded successfully.`
      );
    } catch (error) {
      setUploadError(errorMessage(error));
    } finally {
      setIsUploading(false);
    }
  };

  const deleteMaterial = async (
    materialId: string
  ): Promise<void> => {
    if (deletingMaterialId !== undefined) {
      return;
    }

    setDeleteError(undefined);
    setDeletingMaterialId(materialId);

    try {
      await removeMaterial(materialId);
      setConfirmingDeleteId(undefined);
    } catch (error) {
      setDeleteError({
        materialId,
        message: errorMessage(error)
      });
    } finally {
      setDeletingMaterialId(undefined);
    }
  };

  const handleFileInput = (
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const file =
      event.currentTarget.files?.[0];

    event.currentTarget.value = "";

    if (file !== undefined) {
      void uploadPdf(file);
    }
  };

  const handleDragOver = (
    event: DragEvent<HTMLDivElement>
  ) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setIsDragging(true);
  };

  const handleDragLeave = (
    event: DragEvent<HTMLDivElement>
  ) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (
    event: DragEvent<HTMLDivElement>
  ) => {
    event.preventDefault();
    setIsDragging(false);

    const file =
      event.dataTransfer.files[0];

    if (file !== undefined) {
      void uploadPdf(file);
    }
  };

  return (
    <aside className="h-screen overflow-x-hidden overflow-y-auto border-slate-800 border-r bg-slate-950 p-5 max-md:h-auto max-md:max-h-[45vh] max-md:border-r-0 max-md:border-b">
      <div className="mb-8 flex items-center gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-sky-400 to-indigo-500 font-extrabold text-white">
          P
        </div>

        <div className="min-w-0">
          <strong className="block truncate text-slate-100">
            Proxus Tutor
          </strong>

          <span className="block truncate text-slate-400 text-sm">
            Academic assistant
          </span>
        </div>
      </div>

      <section className="mb-6 min-w-0">
        <div className="mb-3">
          <h2 className="font-semibold text-slate-300 text-sm uppercase tracking-widest">
            Study materials
          </h2>

          <p className="mt-1 text-slate-500 text-xs">
            Add the PDFs that the tutor should use.
          </p>
        </div>

        <div
          className={`min-w-0 rounded-2xl border border-dashed p-4 transition ${
            isDragging
              ? "border-sky-400 bg-sky-950/50"
              : "border-slate-700 bg-slate-900/70"
          }`}
          onDragEnter={handleDragOver}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <input
            ref={fileInputRef}
            className="sr-only"
            type="file"
            accept=".pdf,application/pdf"
            disabled={isUploading}
            tabIndex={-1}
            onChange={handleFileInput}
          />

          <div className="flex min-w-0 items-start gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-sky-500/15 font-bold text-sky-300 text-xs">
              PDF
            </div>

            <div className="min-w-0 flex-1">
              <strong className="block truncate text-slate-100 text-sm">
                {isUploading
                  ? "Uploading PDF…"
                  : isDragging
                    ? "Drop the PDF here"
                    : "Upload study material"}
              </strong>

              <span className="mt-1 block text-slate-400 text-xs">
                PDF only · Maximum 10 MB
              </span>
            </div>
          </div>

          <button
            className="mt-4 w-full rounded-xl bg-sky-500 px-4 py-2.5 font-semibold text-slate-950 text-sm transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
            type="button"
            disabled={isUploading}
            onClick={() =>
              fileInputRef.current?.click()
            }
          >
            {isUploading
              ? "Uploading…"
              : "Choose PDF"}
          </button>
        </div>

        {uploadError !== undefined && (
          <p
            className="mt-3 break-words rounded-xl border border-red-500/30 bg-red-950/40 px-3 py-2 text-red-200 text-sm"
            role="alert"
          >
            {uploadError}
          </p>
        )}

        {uploadSuccess !== undefined && (
          <p
            className="mt-3 break-words rounded-xl border border-emerald-500/30 bg-emerald-950/40 px-3 py-2 text-emerald-200 text-sm"
            role="status"
          >
            {uploadSuccess}
          </p>
        )}

        <div className="mt-4 min-w-0">
          {AsyncResult.matchWithError(materials, {
            onInitial: () => (
              <p className="text-slate-400">
                Loading materials…
              </p>
            ),

            onError: (error) => (
              <p className="break-words text-red-200">
                {String(error)}
              </p>
            ),

            onDefect: (defect) => (
              <p className="break-words text-red-200">
                {String(defect)}
              </p>
            ),

            onSuccess: ({ value }) =>
              value.materials.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 px-3 py-4 text-center">
                  <p className="text-slate-400 text-sm">
                    No uploaded PDFs yet.
                  </p>
                </div>
              ) : (
                <details
                  className="min-w-0 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900"
                  open
                >
                  <summary className="cursor-pointer px-4 py-3 font-medium text-slate-100 marker:text-sky-400">
                    {value.materials.length}{" "}
                    material
                    {value.materials.length === 1
                      ? ""
                      : "s"}
                  </summary>

                  <ul className="grid min-w-0 gap-2 border-slate-800 border-t p-3">
                    {value.materials.map(
                      (material) => {
                        const isConfirming =
                          confirmingDeleteId ===
                          material.id;

                        const isDeleting =
                          deletingMaterialId ===
                          material.id;

                        const materialDeleteError =
                          deleteError?.materialId ===
                          material.id
                            ? deleteError.message
                            : undefined;

                        return (
                          <li
                            className="min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-slate-950/70 p-3"
                            key={material.id}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-sky-500/10 font-bold text-sky-300 text-[10px]">
                                PDF
                              </div>

                              <div className="min-w-0 flex-1">
                                <strong
                                  className="block truncate text-slate-100 text-sm"
                                  title={readableTitle(
                                    material.title
                                  )}
                                >
                                  {readableTitle(
                                    material.title
                                  )}
                                </strong>

                                <span
                                  className="mt-1 block truncate text-slate-500 text-xs"
                                  title={material.fileName}
                                >
                                  {material.pageCount}{" "}
                                  {material.pageCount === 1
                                    ? "page"
                                    : "pages"}{" "}
                                  · PDF
                                </span>
                              </div>

                              <button
                                className="grid size-9 shrink-0 place-items-center rounded-lg border border-transparent text-slate-500 transition hover:border-red-500/30 hover:bg-red-950/40 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-50"
                                type="button"
                                disabled={
                                  deletingMaterialId !==
                                  undefined
                                }
                                aria-label={`Delete ${readableTitle(
                                  material.title
                                )}`}
                                title="Delete material"
                                onClick={() => {
                                  setDeleteError(undefined);
                                  setConfirmingDeleteId(
                                    isConfirming
                                      ? undefined
                                      : material.id
                                  );
                                }}
                              >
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
                                    d="M14.74 9 14.4 18m-4.8 0L9.26 9m9.97-3.21c.34.05.68.1 1.01.16M19.23 5.79 18.16 19.67A2.25 2.25 0 0 1 15.92 21H8.08a2.25 2.25 0 0 1-2.24-2.08L4.77 5.79m14.46 0a48.1 48.1 0 0 0-3.48-.4m-10.98.4c.34-.06.68-.11 1.02-.16m0 0a48.11 48.11 0 0 1 3.48-.4m6.48.16V4.48c0-1.18-.91-2.17-2.09-2.2a51.96 51.96 0 0 0-3.32 0c-1.18.03-2.09 1.02-2.09 2.2v.91m7.5 0a48.67 48.67 0 0 0-7.5 0"
                                  />
                                </svg>
                              </button>
                            </div>

                            {isConfirming && (
                              <div className="mt-3 rounded-lg border border-red-500/20 bg-red-950/30 p-3">
                                <p className="text-red-100 text-xs">
                                  Delete this PDF? This
                                  action cannot be undone.
                                </p>

                                <div className="mt-3 flex justify-end gap-2">
                                  <button
                                    className="rounded-lg px-3 py-1.5 font-medium text-slate-300 text-xs transition hover:bg-slate-800"
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() =>
                                      setConfirmingDeleteId(
                                        undefined
                                      )
                                    }
                                  >
                                    Cancel
                                  </button>

                                  <button
                                    className="rounded-lg bg-red-500 px-3 py-1.5 font-semibold text-white text-xs transition hover:bg-red-400 disabled:cursor-wait disabled:bg-red-900"
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() =>
                                      void deleteMaterial(
                                        material.id
                                      )
                                    }
                                  >
                                    {isDeleting
                                      ? "Deleting…"
                                      : "Delete"}
                                  </button>
                                </div>
                              </div>
                            )}

                            {materialDeleteError !==
                              undefined && (
                              <p
                                className="mt-3 break-words rounded-lg bg-red-950/40 px-3 py-2 text-red-200 text-xs"
                                role="alert"
                              >
                                {materialDeleteError}
                              </p>
                            )}
                          </li>
                        );
                      }
                    )}
                  </ul>
                </details>
              )
          })}
        </div>
      </section>

      <section className="mb-6 min-w-0">
        <div className="mb-3">
          <h2 className="font-semibold text-slate-300 text-sm uppercase tracking-widest">
            Artifacts
          </h2>
        </div>

        {AsyncResult.matchWithError(artifacts, {
          onInitial: () => (
            <p className="text-slate-400">
              Loading artifacts…
            </p>
          ),

          onError: (error) => (
            <p className="break-words text-red-200">
              {String(error)}
            </p>
          ),

          onDefect: (defect) => (
            <p className="break-words text-red-200">
              {String(defect)}
            </p>
          ),

          onSuccess: ({ value }) =>
            value.artifacts.length === 0 ? (
              <p className="text-slate-400">
                No notes, quizzes, or tests yet.
              </p>
            ) : (
              <details className="min-w-0 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
                <summary className="cursor-pointer px-4 py-3 font-medium text-slate-100 marker:text-sky-400">
                  {value.artifacts.length}{" "}
                  artifact
                  {value.artifacts.length === 1
                    ? ""
                    : "s"}
                </summary>

                <ul className="grid min-w-0 gap-2 border-slate-800 border-t p-3">
                  {value.artifacts.map(
                    (artifact) => (
                      <li
                        className="min-w-0"
                        key={artifact.id}
                      >
                        <button
                          className={`w-full min-w-0 overflow-hidden rounded-xl p-3 text-left transition hover:border-sky-500 hover:bg-slate-950 ${
                            selectedArtifactId ===
                            artifact.id
                              ? "border border-sky-500 bg-sky-950/40"
                              : "border border-transparent bg-slate-950/70"
                          }`}
                          type="button"
                          onClick={() =>
                            onSelectArtifact(
                              artifact.id
                            )
                          }
                        >
                          <strong className="block truncate text-slate-100">
                            {artifact.title}
                          </strong>

                          <span className="mt-1 block truncate text-slate-400 text-sm">
                            {artifact.kind} ·{" "}
                            {artifact.id}
                          </span>
                        </button>
                      </li>
                    )
                  )}
                </ul>
              </details>
            )
        })}
      </section>
    </aside>
  );
}