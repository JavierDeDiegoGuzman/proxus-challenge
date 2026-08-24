/// <reference types="vite/client" />

import { useAtomSet } from "@effect/atom-react";
import type { PdfTask } from "@proxus/shared";
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent
} from "react";
import type {
  HighlightColor,
  NoteAction,
  PdfProject,
  TextHighlight,
  WorkspaceNote
} from "../App.tsx";
import { StreamRequestError } from "../api-client/stream-ndjson.ts";
import { extractDocumentAction } from "../domain/documents/atoms.ts";
import { canonicalSelectionFromOffsets } from "../domain/documents/selection.ts";
import { streamPdfTask } from "../domain/pdf-assistant/stream.ts";
import { MarkdownContent } from "./MarkdownContent.tsx";

interface ArtifactWorkspaceProps {
  readonly project: PdfProject | undefined;
  readonly notesOpen: boolean;
  readonly onCreateProject: () => void;
  readonly onOpenNotes: (noteIds: readonly string[]) => void;
  readonly onPdfUploaded: () => void;
  readonly onUpdateProject: (projectId: string, update: (project: PdfProject) => PdfProject) => void;
}

interface SelectedPassage {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly wordCount: number;
}

type DocumentSelection =
  | { readonly type: "empty" }
  | { readonly type: "too-short"; readonly wordCount: number }
  | { readonly type: "too-long"; readonly wordCount: number }
  | { readonly type: "valid"; readonly passage: SelectedPassage };

interface TextSegment {
  readonly start: number;
  readonly end: number;
  readonly color: HighlightColor | undefined;
  readonly noteIds: readonly string[];
}

interface ToolbarPosition {
  readonly x: number;
  readonly y: number;
}

interface ToolbarDragState {
  readonly pointerId: number;
  readonly pointerStartX: number;
  readonly pointerStartY: number;
  readonly positionStart: ToolbarPosition;
  readonly minimumX: number;
  readonly maximumX: number;
  readonly minimumY: number;
  readonly maximumY: number;
}

interface NotesPanelProps {
  readonly project: PdfProject | undefined;
  readonly expandedNoteIds: readonly string[];
  readonly revealedNoteIds: readonly string[];
  readonly onClose: () => void;
  readonly onDeleteNote: (noteId: string) => void;
  readonly onToggleNote: (noteId: string) => void;
  readonly onUpdateNoteContent: (noteId: string, content: string) => void;
  readonly onUpdateNoteTitle: (noteId: string, title: string) => void;
}

const HIGHLIGHT_COLORS: ReadonlyArray<{ readonly name: HighlightColor; readonly value: string }> = [
  { name: "yellow", value: "#FFF176" },
  { name: "green", value: "#B9F6CA" },
  { name: "pink", value: "#FFB3D1" },
  { name: "blue", value: "#A7E8F2" }
];

const MAX_PDF_PAGES = 20;
const MIN_SELECTION_WORDS = 15;
const MAX_SELECTION_WORDS = 250;
const TASK_BY_ACTION: Record<Exclude<NoteAction, "Manual note">, PdfTask> = {
  Summarize: "summarize",
  Expand: "expand",
  Simplify: "simplify"
};

/** Displays the PDF upload or reader state and coordinates selections, highlights, notes, and movable tools. */
export function ArtifactWorkspace({
  project,
  notesOpen,
  onCreateProject,
  onOpenNotes,
  onPdfUploaded,
  onUpdateProject
}: ArtifactWorkspaceProps) {
  const extractDocument = useAtomSet(extractDocumentAction, { mode: "promise" });
  const [selectedPassage, setSelectedPassage] = useState<SelectedPassage>();
  const [selectionError, setSelectionError] = useState<string>();
  const [uploadError, setUploadError] = useState<string>();
  const [selectedHighlightColor, setSelectedHighlightColor] = useState<HighlightColor>("yellow");
  const [toolbarPosition, setToolbarPosition] = useState<ToolbarPosition>({ x: 0, y: 0 });
  const [isToolbarDragging, setIsToolbarDragging] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const documentRef = useRef<HTMLDivElement>(null);
  const pdfPanelRef = useRef<HTMLElement>(null);
  const selectionStatusRef = useRef<HTMLDivElement>(null);
  const selectedPassageRef = useRef<SelectedPassage | undefined>(undefined);
  const preserveSelectionRef = useRef(false);
  const toolbarDragRef = useRef<ToolbarDragState | null>(null);
  const generationControllersRef = useRef(new Map<string, AbortController>());

  useEffect(() => {
    selectedPassageRef.current = undefined;
    setSelectedPassage(undefined);
    setSelectionError(undefined);
    setUploadError(undefined);
  }, [project?.id]);

  useEffect(() => () => {
    // Project switches and unmounting cancel note generations whose UI is no longer active.
    for (const controller of generationControllersRef.current.values()) {
      controller.abort();
    }
    generationControllersRef.current.clear();
  }, [project?.id]);

  useEffect(() => {
    const noteIds = new Set(project?.notes.map((note) => note.id) ?? []);
    // Deleting a note must also stop its provider stream instead of paying for discarded output.
    for (const [noteId, controller] of generationControllersRef.current) {
      if (!noteIds.has(noteId)) {
        controller.abort();
        generationControllersRef.current.delete(noteId);
      }
    }
  }, [project?.notes]);

  useEffect(() => {
    if (!notesOpen) {
      // A hidden Notes panel has no incremental consumer, so cancel every active note stream.
      for (const controller of generationControllersRef.current.values()) {
        controller.abort();
      }
    }
  }, [notesOpen]);

  /**
   * Validates and extracts the first chosen PDF, then replaces the project data and reveals the study panels.
   *
   * @param files - Files supplied by the upload input or drop interaction.
   * @returns A promise that resolves after the project or upload error state has been updated.
   */
  const uploadPdf = async (files: FileList | readonly File[]) => {
    const file = files[0];
    if (file === undefined || project === undefined) {
      return;
    }

    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setUploadError("Choose a PDF file to continue.");
      return;
    }

    setIsReading(true);
    setUploadError(undefined);

    try {
      const extracted = await extractDocument(file);

      onUpdateProject(project.id, (current) => ({
        ...current,
        title: file.name.replace(/\.pdf$/iu, ""),
        fileName: file.name,
        pageCount: extracted.pageCount,
        contentHash: extracted.contentHash,
        pages: extracted.pages,
        text: extracted.text,
        highlights: [],
        notes: [],
        messages: []
      }));
      onPdfUploaded();
    } catch (cause) {
      setUploadError(cause instanceof Error ? cause.message : "The PDF could not be read.");
    } finally {
      setIsReading(false);
    }
  };

  /**
   * Stores the current passage in both render state and the document-event reference.
   *
   * @param passage - Selected passage, or `undefined` when no action is pending.
   */
  const storeSelectedPassage = (passage: SelectedPassage | undefined) => {
    selectedPassageRef.current = passage;
    setSelectedPassage(passage);
  };

  /** Removes the unconfirmed highlight for the current passage and clears its pending actions. */
  const cancelPendingSelection = () => {
    const passage = selectedPassageRef.current;
    if (project !== undefined && passage !== undefined) {
      // Only an exact range without note links is provisional; confirmed highlights must remain.
      onUpdateProject(project.id, (current) => ({
        ...current,
        highlights: current.highlights.filter((highlight) =>
          highlight.start !== passage.start
          || highlight.end !== passage.end
          || highlight.noteIds.length > 0
        )
      }));
    }

    storeSelectedPassage(undefined);
    setSelectionError(undefined);
  };

  /** Synchronizes the toolbar and cancels an unconfirmed highlight when the native selection disappears. */
  const captureSelection = () => {
    const selection = project?.text === undefined
      ? { type: "empty" } as const
      : readDocumentSelection(documentRef.current, project.text);
    if (selection.type === "empty") {
      if (preserveSelectionRef.current) {
        // Rendering a highlight replaces the selected text node and emits one empty selection change.
        preserveSelectionRef.current = false;
        return;
      }
      cancelPendingSelection();
      return;
    }

    if (selection.type === "too-short") {
      storeSelectedPassage(undefined);
      setSelectionError(`Select at least ${MIN_SELECTION_WORDS} words. This selection contains ${selection.wordCount}.`);
      return;
    }

    if (selection.type === "too-long") {
      storeSelectedPassage(undefined);
      setSelectionError(`Select up to ${MAX_SELECTION_WORDS} words. This selection contains ${selection.wordCount}.`);
      window.getSelection()?.removeAllRanges();
      return;
    }

    setSelectionError(undefined);
    storeSelectedPassage(selection.passage);
  };

  /**
   * Clears pending actions and their provisional highlight when interaction starts outside the controls.
   *
   * @param event - Pointer event whose target determines whether the toolbar should remain active.
   */
  const clearSelectionOnOutsidePointer = (event: PointerEvent) => {
    if (event.target instanceof Node && !selectionStatusRef.current?.contains(event.target)) {
      cancelPendingSelection();
    }
  };

  useEffect(() => {
    document.addEventListener("selectionchange", captureSelection);
    document.addEventListener("pointerdown", clearSelectionOnOutsidePointer, true);
    return () => {
      document.removeEventListener("selectionchange", captureSelection);
      document.removeEventListener("pointerdown", clearSelectionOnOutsidePointer, true);
    };
  }, [project?.id, project?.text]);

  /**
   * Applies a color to a passage and recolors an exact existing range without losing note links.
   *
   * @param passage - Text and document offsets that identify the selected range.
   * @param color - Palette color to store for the range.
   */
  const highlightPassage = (passage: SelectedPassage, color: HighlightColor) => {
    if (project === undefined) {
      return;
    }

    preserveSelectionRef.current = true;
    const highlight: TextHighlight = {
      id: crypto.randomUUID(),
      start: passage.start,
      end: passage.end,
      color,
      noteIds: []
    };
    onUpdateProject(project.id, (current) => ({
      ...current,
      highlights: current.highlights.some((item) => item.start === highlight.start && item.end === highlight.end)
        ? current.highlights.map((item) => item.start === highlight.start && item.end === highlight.end
            ? { ...item, color }
            : item)
        : [...current.highlights, highlight]
    }));
  };

  /** Stores the current text selection with the active highlight color. */
  const highlightCurrentSelection = () => {
    if (project?.text === undefined) {
      return;
    }

    const selection = readDocumentSelection(documentRef.current, project.text);
    if (selection.type === "valid") {
      storeSelectedPassage(selection.passage);
      highlightPassage(selection.passage, selectedHighlightColor);
    }
  };

  /**
   * Selects a palette color and immediately recolors any active passage.
   *
   * @param color - Palette color to activate.
   */
  const selectHighlightColor = (color: HighlightColor) => {
    setSelectedHighlightColor(color);
    if (selectedPassage !== undefined) {
      highlightPassage(selectedPassage, color);
    }
  };

  /**
   * Starts dragging the selection toolbar from a non-button area.
   *
   * @param event - Pointer event used to capture the pointer and calculate movement bounds.
   */
  const startToolbarDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target instanceof Element && event.target.closest("button") !== null)) {
      return;
    }

    const panel = pdfPanelRef.current;
    const toolbar = selectionStatusRef.current;
    if (panel === null || toolbar === null) {
      return;
    }

    const panelBounds = panel.getBoundingClientRect();
    const toolbarBounds = toolbar.getBoundingClientRect();
    // Convert the panel edges into allowed offsets so the toolbar cannot be dragged out of view.
    toolbarDragRef.current = {
      pointerId: event.pointerId,
      pointerStartX: event.clientX,
      pointerStartY: event.clientY,
      positionStart: toolbarPosition,
      minimumX: toolbarPosition.x + panelBounds.left - toolbarBounds.left,
      maximumX: toolbarPosition.x + panelBounds.right - toolbarBounds.right,
      minimumY: toolbarPosition.y + panelBounds.top - toolbarBounds.top,
      maximumY: toolbarPosition.y + panelBounds.bottom - toolbarBounds.bottom
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsToolbarDragging(true);
    event.preventDefault();
  };

  /**
   * Moves the selection toolbar with a captured pointer while keeping it inside the PDF panel.
   *
   * @param event - Pointer movement associated with the active drag operation.
   */
  const dragToolbar = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = toolbarDragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) {
      return;
    }

    setToolbarPosition({
      x: clamp(drag.positionStart.x + event.clientX - drag.pointerStartX, drag.minimumX, drag.maximumX),
      y: clamp(drag.positionStart.y + event.clientY - drag.pointerStartY, drag.minimumY, drag.maximumY)
    });
  };

  /**
   * Finishes the active toolbar drag and releases its captured pointer.
   *
   * @param event - Pointer event ending or cancelling the drag operation.
   */
  const finishToolbarDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (toolbarDragRef.current?.pointerId !== event.pointerId) {
      return;
    }

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    toolbarDragRef.current = null;
    setIsToolbarDragging(false);
  };

  /**
   * Repositions the toolbar with arrow keys or restores its default position with Home.
   *
   * @param event - Keyboard event received by the toolbar itself rather than one of its buttons.
   */
  const moveToolbarWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) {
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      setToolbarPosition({ x: 0, y: 0 });
      return;
    }

    const distance = event.shiftKey ? 30 : 10;
    const movement = {
      ArrowDown: { x: 0, y: distance },
      ArrowLeft: { x: -distance, y: 0 },
      ArrowRight: { x: distance, y: 0 },
      ArrowUp: { x: 0, y: -distance }
    }[event.key];
    if (movement === undefined) {
      return;
    }

    const panel = pdfPanelRef.current;
    const toolbar = selectionStatusRef.current;
    if (panel === null || toolbar === null) {
      return;
    }

    event.preventDefault();
    const panelBounds = panel.getBoundingClientRect();
    const toolbarBounds = toolbar.getBoundingClientRect();
    // Rebase the current rectangles into offset bounds after each keyboard movement.
    setToolbarPosition((current) => ({
      x: clamp(
        current.x + movement.x,
        current.x + panelBounds.left - toolbarBounds.left,
        current.x + panelBounds.right - toolbarBounds.right
      ),
      y: clamp(
        current.y + movement.y,
        current.y + panelBounds.top - toolbarBounds.top,
        current.y + panelBounds.bottom - toolbarBounds.bottom
      )
    }));
  };

  /**
   * Creates a note, links its highlight, and streams generated content for AI actions.
   *
   * @param action - Manual or AI transformation selected for the captured passage.
   */
  const createNote = async (action: NoteAction) => {
    if (project === undefined || selectedPassage === undefined) {
      return;
    }
    if (action !== "Manual note" && project.contentHash === undefined) {
      setSelectionError("The PDF reference is unavailable. Upload the document again.");
      return;
    }

    const projectId = project.id;
    const contentHash = project.contentHash;
    const passage = selectedPassage;
    const note: WorkspaceNote = {
      id: crypto.randomUUID(),
      action,
      title: action,
      quote: passage.text,
      content: "",
      status: action === "Manual note" ? "complete" : "generating"
    };
    onUpdateProject(projectId, (current) => {
      // Reuse the automatic highlight so the note and its selected range share one lifecycle.
      const matchingHighlight = current.highlights.find((highlight) =>
        highlight.start === passage.start && highlight.end === passage.end
      );
      const highlights = matchingHighlight === undefined
        ? [...current.highlights, {
            id: crypto.randomUUID(),
            start: passage.start,
            end: passage.end,
            color: "yellow" as const,
            noteIds: [note.id]
          }]
        : current.highlights.map((highlight) => highlight.id === matchingHighlight.id
            ? { ...highlight, noteIds: [...highlight.noteIds, note.id] }
            : highlight);

      return { ...current, highlights, notes: [...current.notes, note] };
    });
    onOpenNotes([note.id]);
    storeSelectedPassage(undefined);
    window.getSelection()?.removeAllRanges();

    if (action === "Manual note" || contentHash === undefined) {
      return;
    }

    /** Replaces one generated note snapshot without disturbing its title, quote, or highlight. */
    const updateGeneratedNote = (
      update: (current: WorkspaceNote) => WorkspaceNote
    ) => {
      onUpdateProject(projectId, (current) => ({
        ...current,
        notes: current.notes.map((currentNote) =>
          currentNote.id === note.id ? update(currentNote) : currentNote
        )
      }));
    };

    const controller = new AbortController();
    generationControllersRef.current.set(note.id, controller);
    let completed = false;

    try {
      for await (const event of streamPdfTask({
        contentHash,
        startOffset: passage.start,
        endOffset: passage.end,
        task: TASK_BY_ACTION[action]
      }, controller.signal)) {
        if (event.type === "output") {
          updateGeneratedNote((current) => ({
            ...current,
            content: event.output,
            status: "generating"
          }));
        } else if (event.type === "error") {
          updateGeneratedNote((current) => ({
            ...current,
            content: event.message,
            status: "error"
          }));
        } else {
          completed = true;
          updateGeneratedNote((current) => ({
            ...current,
            status: current.status === "error" ? "error" : "complete"
          }));
        }
      }

      if (!completed) {
        updateGeneratedNote((current) => ({
          ...current,
          content: "The note generation ended unexpectedly. Please try again.",
          status: "error"
        }));
      }
    } catch (cause) {
      const message = controller.signal.aborted
        ? "Generation cancelled."
        : cause instanceof StreamRequestError
          ? cause.message
          : "The AI assistant is unavailable. Please try again.";
      updateGeneratedNote((current) => ({ ...current, content: message, status: "error" }));
    } finally {
      if (generationControllersRef.current.get(note.id) === controller) {
        generationControllersRef.current.delete(note.id);
      }
    }
  };

  if (project === undefined) {
    return (
      <main className="pdf-panel empty-project-state">
        <div>
          <span className="empty-state-icon" aria-hidden="true">＋</span>
          <h2>Create your first project</h2>
          <p>Projects keep a PDF, its highlights, notes, and chat together.</p>
          <button className="primary-button" type="button" onClick={onCreateProject}>New project</button>
        </div>
      </main>
    );
  }

  if (project.text === undefined || project.pages === undefined) {
    return (
      <main className="pdf-panel upload-state">
        <label
          className={`upload-zone ${isDragging ? "is-dragging" : ""}`}
          onDragEnter={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            void uploadPdf(event.dataTransfer.files);
          }}
        >
          <input
            type="file"
            accept="application/pdf,.pdf"
            disabled={isReading}
            onChange={(event) => {
              if (event.currentTarget.files !== null) {
                void uploadPdf(event.currentTarget.files);
              }
            }}
          />
          <span className="upload-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
              <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14v5h14v-5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <p className="upload-kicker">Start studying</p>
          <h2>Upload PDF</h2>
          <p>{isReading ? "Extracting selectable text…" : "Drop a file here or click to browse"}</p>
          <span className="upload-requirement">PDF · Up to {MAX_PDF_PAGES} pages · Selectable text</span>
        </label>
        {uploadError !== undefined && (
          <div className="upload-error-backdrop">
            <section className="upload-error-dialog" role="alertdialog" aria-modal="true" aria-labelledby="upload-error-title">
              <button className="upload-error-close" type="button" aria-label="Close upload error" onClick={() => setUploadError(undefined)}>×</button>
              <span className="upload-error-icon" aria-hidden="true">!</span>
              <h2 id="upload-error-title">PDF not supported</h2>
              <p>{uploadError}</p>
              <button className="primary-button" type="button" onClick={() => setUploadError(undefined)}>Choose another PDF</button>
            </section>
          </div>
        )}
      </main>
    );
  }

  const documentText = project.text;
  const documentPages = project.pages;

  return (
    <main ref={pdfPanelRef} className="pdf-panel">
      <div
        ref={selectionStatusRef}
        className={`selection-status ${isToolbarDragging ? "is-dragging" : ""}`}
        aria-label="Selection tools. Drag to move, use arrow keys to reposition, or press Home to reset."
        aria-live="polite"
        tabIndex={0}
        style={{ transform: `translate(calc(-50% + ${toolbarPosition.x}px), ${toolbarPosition.y}px)` }}
        onKeyDown={moveToolbarWithKeyboard}
        onPointerCancel={finishToolbarDrag}
        onPointerDown={startToolbarDrag}
        onPointerMove={dragToolbar}
        onPointerUp={finishToolbarDrag}
      >
        {selectionError !== undefined
          ? <p className="selection-error">{selectionError}</p>
          : (
              <div className="selection-toolbar">
                <span className="selection-counter">
                  <strong>{selectedPassage?.wordCount ?? 0}</strong> {selectedPassage?.wordCount === 1 ? "word" : "words"} selected
                </span>
                <div className="highlight-palette" aria-label="Highlight colors">
                  {HIGHLIGHT_COLORS.map((color) => (
                    <button
                      className={selectedHighlightColor === color.name ? "is-selected" : ""}
                      key={color.name}
                      type="button"
                      aria-label={`Use ${color.name} highlight`}
                      aria-pressed={selectedHighlightColor === color.name}
                      title={`Use ${color.name} highlight`}
                      style={{ backgroundColor: color.value }}
                      onPointerDown={(event) => event.preventDefault()}
                      onClick={() => selectHighlightColor(color.name)}
                    >
                      {selectedHighlightColor === color.name && <span aria-hidden="true">✓</span>}
                    </button>
                  ))}
                </div>
                {selectedPassage !== undefined && (
                  <div className="note-actions">
                    {(["Summarize", "Expand", "Simplify", "Manual note"] as const).map((action) => (
                      <button
                        key={action}
                        type="button"
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={() => void createNote(action)}
                      >
                        {action}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
      </div>

      <div className="document-scroll">
        <div
          ref={documentRef}
          className="document-pages"
          aria-label="Extracted PDF text"
          onPointerUp={highlightCurrentSelection}
          onKeyUp={highlightCurrentSelection}
        >
          {documentPages.map((page, index) => {
            const previousPage = documentPages[index - 1];
            // Keep the canonical separator as a text node between visual pages so global offsets remain exact.
            const separator = previousPage === undefined
              ? ""
              : documentText.slice(previousPage.endOffset, page.startOffset);

            return (
              <Fragment key={page.pageNumber}>
                {separator}
                <article
                  className="document-page"
                  aria-label={`Page ${page.pageNumber}`}
                  data-page-label={`Page ${page.pageNumber}`}
                >
                  <div className="document-text">
                    {buildTextSegments(
                      documentText,
                      project.highlights,
                      page.startOffset,
                      page.endOffset
                    ).map((segment) => {
                      const content = documentText.slice(segment.start, segment.end);
                      return segment.color === undefined
                        ? <span key={`${segment.start}-${segment.end}`} data-start-offset={segment.start}>{content}</span>
                        : (
                            <mark
                              key={`${segment.start}-${segment.end}`}
                              data-start-offset={segment.start}
                              className={`highlight-${segment.color} ${segment.noteIds.length > 0 ? "has-notes" : ""}`}
                              role={segment.noteIds.length > 0 ? "button" : undefined}
                              tabIndex={segment.noteIds.length > 0 ? 0 : undefined}
                              aria-label={segment.noteIds.length > 0 ? `Open ${segment.noteIds.length} associated note${segment.noteIds.length === 1 ? "" : "s"}` : undefined}
                              onClick={() => onOpenNotes(segment.noteIds)}
                              onKeyDown={(event) => {
                                if (segment.noteIds.length > 0 && (event.key === "Enter" || event.key === " ")) {
                                  event.preventDefault();
                                  onOpenNotes(segment.noteIds);
                                }
                              }}
                            >
                              {content}
                            </mark>
                          );
                    })}
                  </div>
                </article>
              </Fragment>
            );
          })}
        </div>
      </div>
    </main>
  );
}

/** Displays independently collapsible notes, including persistently editable manual notes. */
export function NotesPanel({
  project,
  expandedNoteIds,
  revealedNoteIds,
  onClose,
  onDeleteNote,
  onToggleNote,
  onUpdateNoteContent,
  onUpdateNoteTitle
}: NotesPanelProps) {
  const notes = project?.notes ?? [];

  useEffect(() => {
    const focusedNoteId = revealedNoteIds[0];
    if (focusedNoteId !== undefined) {
      document.getElementById(`note-${focusedNoteId}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [revealedNoteIds]);

  return (
    <aside className="side-panel notes-panel" aria-label="PDF notes">
      <button className="panel-collapse panel-collapse-left" type="button" aria-label="Close notes panel" onClick={onClose}>
        <span aria-hidden="true">›</span>
      </button>

      <header className="panel-header">
        <h2>Notes <span>{notes.length}</span></h2>
      </header>

      <div className="notes-list">
        {notes.length === 0
          ? (
              <div className="notes-empty">
                <span aria-hidden="true">✦</span>
                <h3>No notes yet</h3>
                <p>Select text in the PDF and choose an action.</p>
              </div>
            )
          : notes.map((note, index) => {
              const expanded = expandedNoteIds.includes(note.id);

              /** Updates the title of the note rendered by this list item. */
              const handleTitleChange = (event: ChangeEvent<HTMLInputElement>) => {
                onUpdateNoteTitle(note.id, event.currentTarget.value);
              };

              return (
                <article
                  className={`note-card ${revealedNoteIds.includes(note.id) ? "is-revealed" : ""} ${note.status === "error" ? "is-error" : ""}`}
                  id={`note-${note.id}`}
                  key={note.id}
                  aria-busy={note.status === "generating"}
                >
                  <header>
                    <span className="note-number">{String(index + 1).padStart(2, "0")}</span>
                    <input
                      className="note-title-input"
                      value={note.title}
                      aria-label={`Title for ${note.action} note`}
                      onChange={handleTitleChange}
                    />
                    <button
                      className="note-toggle"
                      type="button"
                      aria-expanded={expanded}
                      aria-label={`${expanded ? "Collapse" : "Expand"} ${note.title || "untitled"} note`}
                      onClick={() => onToggleNote(note.id)}
                    >
                      <ChevronIcon expanded={expanded} />
                    </button>
                    <button className="delete-note-button" type="button" aria-label={`Delete ${note.title || "untitled"} note`} onClick={() => onDeleteNote(note.id)}>
                      <TrashIcon />
                    </button>
                  </header>
                  {expanded && (
                    <div className="note-body">
                      <blockquote>“{note.quote}”</blockquote>
                      {note.action === "Manual note"
                        ? (
                            <div className="manual-note-editor">
                              <textarea
                                className="manual-note-input"
                                value={note.content}
                                rows={5}
                                aria-label="Manual note content"
                                placeholder="Write your note…"
                                onChange={(event) => onUpdateNoteContent(note.id, event.currentTarget.value)}
                              />
                              {note.content.trim().length > 0 && (
                                <section className="manual-note-preview" aria-label="Manual note preview">
                                  <p className="manual-note-preview-label">Preview</p>
                                  <MarkdownContent content={note.content} />
                                </section>
                              )}
                            </div>
                          )
                        : (
                            <div className="generated-note-content" aria-live="polite">
                              <MarkdownContent
                                content={note.content || (note.status === "generating" ? "Generating…" : "")}
                                isStreaming={note.status === "generating"}
                              />
                              {note.status === "generating" && note.content.length > 0 && (
                                <span className="generation-status" role="status">Generating…</span>
                              )}
                            </div>
                          )}
                    </div>
                  )}
                </article>
              );
            })}
      </div>
    </aside>
  );
}

/**
 * Reads and measures a native selection when it belongs to the PDF text.
 *
 * @param container - Element containing the extracted document text.
 * @param documentText - Complete canonical document text used as the selection authority.
 * @returns A discriminated result for an empty, undersized, oversized, or valid selection.
 */
function readDocumentSelection(container: HTMLDivElement | null, documentText: string): DocumentSelection {
  const nativeSelection = window.getSelection();
  if (nativeSelection === null || nativeSelection.rangeCount === 0 || container === null) {
    return { type: "empty" };
  }

  const range = nativeSelection.getRangeAt(0);
  if (range.collapsed || !container.contains(range.commonAncestorContainer)) {
    return { type: "empty" };
  }

  const startOffset = readCanonicalBoundary(container, range.startContainer, range.startOffset, "start");
  const endOffset = readCanonicalBoundary(container, range.endContainer, range.endOffset, "end");
  if (startOffset === undefined || endOffset === undefined) {
    return { type: "empty" };
  }

  const canonicalSelection = canonicalSelectionFromOffsets(documentText, startOffset, endOffset);
  if (canonicalSelection === undefined) {
    return { type: "empty" };
  }

  const wordCount = canonicalSelection.text.split(/\s+/u).length;
  if (wordCount < MIN_SELECTION_WORDS) {
    return { type: "too-short", wordCount };
  }
  if (wordCount > MAX_SELECTION_WORDS) {
    return { type: "too-long", wordCount };
  }

  return {
    type: "valid",
    passage: { ...canonicalSelection, wordCount }
  };
}

type BoundaryEdge = "start" | "end";

interface TextBoundary {
  readonly node: Text;
  readonly offset: number;
}

/**
 * Converts a DOM range boundary into its canonical document offset.
 *
 * @param container - Root of the rendered canonical document.
 * @param node - Native range boundary node.
 * @param offset - Native UTF-16 text offset or child-node position.
 * @param edge - Selection edge used to resolve element boundaries toward selected content.
 * @returns The matching canonical UTF-16 offset, or `undefined` outside an offset-bearing fragment.
 */
function readCanonicalBoundary(
  container: HTMLDivElement,
  node: Node,
  offset: number,
  edge: BoundaryEdge
): number | undefined {
  const boundary = resolveTextBoundary(node, offset, edge);
  const offsetHost = boundary?.node.parentElement?.closest<HTMLElement>("[data-start-offset]");
  if (
    boundary === undefined
    || offsetHost === undefined
    || offsetHost === null
    || !container.contains(offsetHost)
  ) {
    return undefined;
  }

  const fragmentStart = Number(offsetHost.dataset.startOffset);
  if (!Number.isSafeInteger(fragmentStart)) {
    return undefined;
  }

  // Measure only within the annotated fragment, then add its canonical base offset.
  const fragmentRange = document.createRange();
  fragmentRange.selectNodeContents(offsetHost);
  fragmentRange.setEnd(boundary.node, boundary.offset);
  return fragmentStart + fragmentRange.toString().length;
}

/**
 * Resolves text and element range boundaries to a concrete text-node position.
 *
 * @param node - Text or element node stored by the native range.
 * @param offset - Text offset or child position within that node.
 * @param edge - Direction that determines which adjacent text belongs to the selection.
 * @returns A text-node boundary suitable for canonical offset measurement.
 */
function resolveTextBoundary(node: Node, offset: number, edge: BoundaryEdge): TextBoundary | undefined {
  if (node instanceof Text) {
    return { node, offset };
  }
  if (!(node instanceof Element)) {
    return undefined;
  }

  if (edge === "start") {
    const nextChild = node.childNodes.item(offset);
    const textNode = nextChild === null ? findTextDescendant(node, "end") : findTextDescendant(nextChild, "start");
    return textNode === undefined
      ? undefined
      : { node: textNode, offset: nextChild === null ? textNode.data.length : 0 };
  }

  const previousChild = offset > 0 ? node.childNodes.item(offset - 1) : null;
  const textNode = previousChild === null ? findTextDescendant(node, "start") : findTextDescendant(previousChild, "end");
  return textNode === undefined
    ? undefined
    : { node: textNode, offset: previousChild === null ? 0 : textNode.data.length };
}

/**
 * Finds the first or last text node within a DOM subtree.
 *
 * @param root - Subtree whose rendered text is being resolved.
 * @param edge - Requested leading or trailing text node.
 * @returns The matching text node, or `undefined` when the subtree has no text.
 */
function findTextDescendant(root: Node, edge: BoundaryEdge): Text | undefined {
  if (root instanceof Text) {
    return root;
  }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let textNode = walker.nextNode() as Text | null;
  if (edge === "start") {
    return textNode ?? undefined;
  }

  let lastTextNode = textNode;
  while (textNode !== null) {
    lastTextNode = textNode;
    textNode = walker.nextNode() as Text | null;
  }
  return lastTextNode ?? undefined;
}

/**
 * Restricts a numeric value to an inclusive range.
 *
 * @param value - Candidate value.
 * @param minimum - Smallest permitted value.
 * @param maximum - Largest permitted value.
 * @returns The value constrained between the supplied limits.
 */
function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

/**
 * Splits a bounded part of the canonical document at highlight boundaries.
 *
 * @param text - Complete canonical document text.
 * @param highlights - Document-level highlighted ranges.
 * @param rangeStart - Inclusive page start offset.
 * @param rangeEnd - Exclusive page end offset.
 * @returns Renderable segments restricted to the requested canonical page range.
 */
function buildTextSegments(
  text: string,
  highlights: readonly TextHighlight[],
  rangeStart = 0,
  rangeEnd = text.length
): readonly TextSegment[] {
  const boundaries = [...new Set([
    rangeStart,
    rangeEnd,
    ...highlights.flatMap((highlight) => [highlight.start, highlight.end])
      .filter((offset) => offset > rangeStart && offset < rangeEnd)
  ])].sort((left, right) => left - right);

  return boundaries.slice(0, -1).map((start, index) => {
    const end = boundaries[index + 1] ?? rangeEnd;
    const activeHighlights = highlights.filter((highlight) => highlight.start <= start && highlight.end >= end);
    return {
      start,
      end,
      color: activeHighlights.at(-1)?.color,
      noteIds: [...new Set(activeHighlights.flatMap((highlight) => highlight.noteIds))]
    };
  });
}

/** Renders the trash icon for note deletion. */
function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5m4-5v5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Renders the expansion state indicator for an individual note. */
function ChevronIcon({ expanded }: { readonly expanded: boolean }) {
  return (
    <svg className={expanded ? "is-expanded" : ""} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="m8 10 4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
