/// <reference types="vite/client" />

import { useEffect, useRef, useState } from "react";
import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type {
  HighlightColor,
  NoteAction,
  PdfProject,
  TextHighlight,
  WorkspaceNote
} from "../App.tsx";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface ArtifactWorkspaceProps {
  readonly project: PdfProject | undefined;
  readonly onCreateProject: () => void;
  readonly onUpdateProject: (projectId: string, update: (project: PdfProject) => PdfProject) => void;
}

interface SelectedPassage {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly wordCount: number;
}

interface TextSegment {
  readonly start: number;
  readonly end: number;
  readonly color?: HighlightColor;
}

interface NotesPanelProps {
  readonly project: PdfProject | undefined;
  readonly compact: boolean;
  readonly onToggleCompact: () => void;
  readonly onClose: () => void;
  readonly onDeleteNote: (noteId: string) => void;
}

const HIGHLIGHT_COLORS: ReadonlyArray<{ readonly name: HighlightColor; readonly value: string }> = [
  { name: "yellow", value: "#FFF176" },
  { name: "green", value: "#B9F6CA" },
  { name: "pink", value: "#FFB3D1" },
  { name: "blue", value: "#A7E8F2" }
];

/** Displays either the PDF upload state or the selectable extracted document. */
export function ArtifactWorkspace({ project, onCreateProject, onUpdateProject }: ArtifactWorkspaceProps) {
  const [selectedPassage, setSelectedPassage] = useState<SelectedPassage>();
  const [selectionError, setSelectionError] = useState<string>();
  const [uploadError, setUploadError] = useState<string>();
  const [isDragging, setIsDragging] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const documentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedPassage(undefined);
    setSelectionError(undefined);
    setUploadError(undefined);
  }, [project?.id]);

  /** Validates and extracts the text from the first chosen PDF file. */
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
      const extracted = await extractPdfText(file);
      if (extracted.text.trim().length === 0) {
        throw new Error("This PDF has no selectable text. Image-only PDFs require OCR.");
      }

      onUpdateProject(project.id, (current) => ({
        ...current,
        title: file.name.replace(/\.pdf$/iu, ""),
        fileName: file.name,
        pageCount: extracted.pageCount,
        text: extracted.text,
        highlights: [],
        notes: []
      }));
    } catch (cause) {
      setUploadError(cause instanceof Error ? cause.message : "The PDF could not be read.");
    } finally {
      setIsReading(false);
    }
  };

  /** Captures a selection inside the document and rejects selections over 100 words. */
  const captureSelection = () => {
    const nativeSelection = window.getSelection();
    const container = documentRef.current;
    if (nativeSelection === null || nativeSelection.rangeCount === 0 || container === null) {
      return;
    }

    const range = nativeSelection.getRangeAt(0);
    if (range.collapsed || !container.contains(range.commonAncestorContainer)) {
      return;
    }

    const rawText = range.toString();
    const text = rawText.trim();
    if (text.length === 0) {
      return;
    }

    const wordCount = text.split(/\s+/u).length;
    if (wordCount > 100) {
      setSelectedPassage(undefined);
      setSelectionError(`Select up to 100 words. This selection contains ${wordCount}.`);
      nativeSelection.removeAllRanges();
      return;
    }

    const contentBeforeSelection = range.cloneRange();
    contentBeforeSelection.selectNodeContents(container);
    contentBeforeSelection.setEnd(range.startContainer, range.startOffset);
    const start = contentBeforeSelection.toString().length + rawText.indexOf(text);

    setSelectionError(undefined);
    setSelectedPassage({ start, end: start + text.length, text, wordCount });
  };

  /** Applies a highlight, replacing an older highlight only where ranges overlap. */
  const highlightSelection = (color: HighlightColor) => {
    if (project === undefined || selectedPassage === undefined) {
      return;
    }

    const highlight: TextHighlight = {
      id: crypto.randomUUID(),
      start: selectedPassage.start,
      end: selectedPassage.end,
      color
    };
    onUpdateProject(project.id, (current) => ({
      ...current,
      highlights: [
        ...current.highlights.filter((item) => item.end <= highlight.start || item.start >= highlight.end),
        highlight
      ]
    }));
  };

  /** Creates a note for the captured passage using the requested demo action. */
  const createNote = (action: NoteAction) => {
    if (project === undefined || selectedPassage === undefined) {
      return;
    }

    const note: WorkspaceNote = {
      id: crypto.randomUUID(),
      action,
      quote: selectedPassage.text,
      content: dummyActionResult(action, selectedPassage.text)
    };
    onUpdateProject(project.id, (current) => ({ ...current, notes: [...current.notes, note] }));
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

  if (project.text === undefined) {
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
          <span className="upload-requirement">PDF · Selectable text · Stored for this session</span>
        </label>
        {uploadError !== undefined && <p className="upload-error" role="alert">{uploadError}</p>}
      </main>
    );
  }

  return (
    <main className="pdf-panel">
      <header className="pdf-header">
        <div className="min-w-0">
          <p className="panel-eyebrow">Reading</p>
          <h2 className="truncate">{project.fileName}</h2>
        </div>
        <span>{project.pageCount} pages</span>
      </header>

      <div className="selection-status" aria-live="polite">
        {selectionError !== undefined
          ? <p className="selection-error">{selectionError}</p>
          : selectedPassage === undefined
            ? <p>Select up to 100 words to highlight or create a note.</p>
            : (
                <div className="selection-toolbar">
                  <span><strong>{selectedPassage.wordCount}</strong> words selected</span>
                  <div className="highlight-palette" aria-label="Highlight colors">
                    {HIGHLIGHT_COLORS.map((color) => (
                      <button
                        key={color.name}
                        type="button"
                        aria-label={`Highlight ${color.name}`}
                        title={`Highlight ${color.name}`}
                        style={{ backgroundColor: color.value }}
                        onClick={() => highlightSelection(color.name)}
                      />
                    ))}
                  </div>
                  <div className="note-actions">
                    {(["Summarize", "Expand", "Simplify"] as const).map((action) => (
                      <button key={action} type="button" onClick={() => createNote(action)}>{action}</button>
                    ))}
                  </div>
                </div>
              )}
      </div>

      <div className="document-scroll">
        <article className="document-page" aria-label="Extracted PDF text">
          <div ref={documentRef} className="document-text" onMouseUp={captureSelection} onKeyUp={captureSelection}>
            {buildTextSegments(project.text, project.highlights).map((segment) => {
              const content = project.text?.slice(segment.start, segment.end);
              return segment.color === undefined
                ? <span key={`${segment.start}-${segment.end}`}>{content}</span>
                : (
                    <mark
                      key={`${segment.start}-${segment.end}`}
                      className={`highlight-${segment.color}`}
                    >
                      {content}
                    </mark>
                  );
            })}
          </div>
          <footer className="document-footer">End of extracted document</footer>
        </article>
      </div>
    </main>
  );
}

/** Displays generated notes in full comment cards or a condensed list. */
export function NotesPanel({ project, compact, onToggleCompact, onClose, onDeleteNote }: NotesPanelProps) {
  const notes = project?.notes ?? [];

  return (
    <aside className={`side-panel notes-panel ${compact ? "is-compact" : ""}`} aria-label="PDF notes">
      <button className="panel-collapse panel-collapse-left" type="button" aria-label="Close notes panel" onClick={onClose}>
        <span aria-hidden="true">›</span>
      </button>

      <header className="panel-header">
        <div>
          <p className="panel-eyebrow">Study comments</p>
          <h2>Notes <span>{notes.length}</span></h2>
        </div>
        <button className="mode-button" type="button" onClick={onToggleCompact}>
          {compact ? "Expanded" : "Compact"}
        </button>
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
          : notes.map((note, index) => (
              <article className="note-card" key={note.id}>
                <header>
                  <span className="note-number">{String(index + 1).padStart(2, "0")}</span>
                  <h3>{note.action}</h3>
                  <button type="button" aria-label={`Delete ${note.action} note`} onClick={() => onDeleteNote(note.id)}>
                    <TrashIcon />
                  </button>
                </header>
                {!compact && <blockquote>“{note.quote}”</blockquote>}
                <p>{note.content}</p>
              </article>
            ))}
      </div>
    </aside>
  );
}

/** Extracts readable text from every PDF page in the browser. */
async function extractPdfText(file: File): Promise<{ readonly text: string; readonly pageCount: number }> {
  const loadingTask = getDocument({ data: await file.arrayBuffer() });
  const pdf = await loadingTask.promise;
  const pages: string[] = [];

  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => "str" in item ? `${item.str}${item.hasEOL ? "\n" : " "}` : "")
        .join("")
        .replace(/[ \t]+\n/gu, "\n")
        .replace(/ {2,}/gu, " ")
        .trim();
      pages.push(`Page ${pageNumber}\n\n${text}`);
    }

    return { text: pages.join("\n\n"), pageCount: pdf.numPages };
  } finally {
    await loadingTask.destroy();
  }
}

/** Converts stored non-overlapping highlights into renderable text segments. */
function buildTextSegments(text: string, highlights: readonly TextHighlight[]): readonly TextSegment[] {
  const segments: TextSegment[] = [];
  let cursor = 0;

  for (const highlight of [...highlights].sort((left, right) => left.start - right.start)) {
    if (cursor < highlight.start) {
      segments.push({ start: cursor, end: highlight.start });
    }
    segments.push({ start: highlight.start, end: highlight.end, color: highlight.color });
    cursor = highlight.end;
  }

  if (cursor < text.length) {
    segments.push({ start: cursor, end: text.length });
  }

  return segments;
}

/** Produces temporary copy for note actions until backend generation is connected. */
function dummyActionResult(action: NoteAction, passage: string): string {
  const preview = passage.length > 150 ? `${passage.slice(0, 147)}…` : passage;

  switch (action) {
    case "Summarize":
      return `In short: ${preview}`;
    case "Expand":
      return `A fuller explanation would connect this idea to its context, causes, and practical implications: ${preview}`;
    case "Simplify":
      return `Put simply, the passage says: ${preview}`;
  }
}

/** Renders the trash icon for note deletion. */
function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5m4-5v5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
