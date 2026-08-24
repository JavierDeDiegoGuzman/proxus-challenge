import type { CanonicalPage } from "@proxus/shared";
import { useMemo, useRef, useState } from "react";
import { ArtifactWorkspace, NotesPanel } from "./components/ArtifactWorkspace.tsx";
import { Chat } from "./components/Chat.tsx";
import { KnowledgeGraphWorkspace } from "./components/KnowledgeGraphWorkspace.tsx";
import { Sidebar } from "./components/Sidebar.tsx";

export type NoteAction = "Summarize" | "Expand" | "Simplify" | "Manual note";
export type HighlightColor = "yellow" | "green" | "pink" | "blue";
export type GenerationStatus = "generating" | "complete" | "error";
export type WorkspaceMode = "text" | "graph";

export interface TextHighlight {
  readonly id: string;
  readonly start: number;
  readonly end: number;
  readonly color: HighlightColor;
  readonly noteIds: readonly string[];
}

export interface WorkspaceNote {
  readonly id: string;
  readonly action: NoteAction;
  readonly title: string;
  readonly quote: string;
  readonly content: string;
  readonly status: GenerationStatus;
}

export interface WorkspaceChatMessage {
  readonly id: string;
  readonly role: "assistant" | "user";
  readonly content: string;
  readonly status: GenerationStatus;
}

export interface PdfProject {
  readonly id: string;
  readonly title: string;
  readonly fileName?: string;
  readonly pageCount?: number;
  readonly contentHash?: string;
  readonly pages?: readonly CanonicalPage[];
  readonly text?: string;
  readonly highlights: readonly TextHighlight[];
  readonly notes: readonly WorkspaceNote[];
  readonly messages: readonly WorkspaceChatMessage[];
}

const INITIAL_PROJECTS: readonly PdfProject[] = [
  {
    id: "cellular-respiration",
    title: "Cellular respiration",
    highlights: [],
    notes: [],
    messages: []
  },
  {
    id: "organic-chemistry",
    title: "Organic chemistry",
    highlights: [],
    notes: [],
    messages: []
  },
  {
    id: "european-history",
    title: "European history",
    highlights: [],
    notes: [],
    messages: []
  }
];

/** Coordinates project state and the responsive PDF study workspace. */
export function App() {
  const [projects, setProjects] = useState<readonly PdfProject[]>(INITIAL_PROJECTS);
  const [activeProjectId, setActiveProjectId] = useState(INITIAL_PROJECTS[0]?.id ?? null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [chatOpen, setChatOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("text");
  const [expandedNoteIds, setExpandedNoteIds] = useState<readonly string[]>([]);
  const [revealedNoteIds, setRevealedNoteIds] = useState<readonly string[]>([]);
  const [projectLimitMessage, setProjectLimitMessage] = useState<string>();
  const workspaceBeforeSidebar = useRef({ chatOpen: true, notesOpen: true });
  const textPanelVisibility = useRef({ chatOpen: true, notesOpen: true });

  const activeProject = useMemo(
    () => projects.find((project) => project.id === activeProjectId),
    [activeProjectId, projects]
  );

  /** Switches reader/graph content while preserving the previous Text-mode panel visibility. */
  const changeWorkspaceMode = (mode: WorkspaceMode) => {
    if (mode === workspaceMode) {
      return;
    }

    if (mode === "graph") {
      textPanelVisibility.current = { chatOpen, notesOpen };
      setWorkspaceMode("graph");
      setChatOpen(true);
      setNotesOpen(false);
      return;
    }

    setWorkspaceMode("text");
    if (sidebarOpen) {
      workspaceBeforeSidebar.current = textPanelVisibility.current;
      setChatOpen(false);
      setNotesOpen(false);
    } else {
      setChatOpen(textPanelVisibility.current.chatOpen);
      setNotesOpen(textPanelVisibility.current.notesOpen);
    }
  };

  /** Creates and activates an empty project while enforcing the ten-project limit. */
  const createProject = () => {
    if (projects.length >= 10) {
      setProjectLimitMessage("You already have 10 projects. Delete one before creating another.");
      setSidebarOpen(true);
      return;
    }

    const id = crypto.randomUUID();
    const project: PdfProject = {
      id,
      title: `Untitled project ${projects.length + 1}`,
      highlights: [],
      notes: [],
      messages: []
    };

    changeWorkspaceMode("text");
    setProjects((current) => [...current, project]);
    setActiveProjectId(id);
    setProjectLimitMessage(undefined);
  };

  /** Deletes a project and selects the next available project when necessary. */
  const deleteProject = (projectId: string) => {
    const remainingProjects = projects.filter((project) => project.id !== projectId);
    setProjects(remainingProjects);
    setProjectLimitMessage(undefined);

    if (activeProjectId === projectId) {
      changeWorkspaceMode("text");
      setActiveProjectId(remainingProjects[0]?.id ?? null);
    }
  };

  /** Applies a focused update to one project without changing the others. */
  const updateProject = (projectId: string, update: (project: PdfProject) => PdfProject) => {
    setProjects((current) => current.map((project) => project.id === projectId ? update(project) : project));
  };

  /** Opens and expands notes associated with a clicked PDF highlight. */
  const openAssociatedNotes = (noteIds: readonly string[]) => {
    if (noteIds.length === 0) {
      return;
    }

    setNotesOpen(true);
    setExpandedNoteIds((current) => [...new Set([...current, ...noteIds])]);
    setRevealedNoteIds([...noteIds]);
  };

  /** Toggles one note without changing the presentation of neighboring notes. */
  const toggleNote = (noteId: string) => {
    setExpandedNoteIds((current) => current.includes(noteId)
      ? current.filter((id) => id !== noteId)
      : [...current, noteId]);
  };

  /**
   * Updates the editable content of one manual note in the active project.
   *
   * @param noteId - Note whose content should change.
   * @param content - Latest user-authored note text.
   */
  const updateNoteContent = (noteId: string, content: string) => {
    if (activeProject === undefined) {
      return;
    }

    updateProject(activeProject.id, (project) => ({
      ...project,
      notes: project.notes.map((note) => note.id === noteId ? { ...note, content } : note)
    }));
  };

  /**
   * Updates the visible title of one note without changing its original action.
   *
   * @param noteId - Note whose title should change.
   * @param title - Latest user-authored note title.
   */
  const updateNoteTitle = (noteId: string, title: string) => {
    if (activeProject === undefined) {
      return;
    }

    updateProject(activeProject.id, (project) => ({
      ...project,
      notes: project.notes.map((note) => note.id === noteId ? { ...note, title } : note)
    }));
  };

  /** Removes a note and deletes its highlight when no other note shares it. */
  const deleteNote = (noteId: string) => {
    if (activeProject === undefined) {
      return;
    }

    updateProject(activeProject.id, (project) => ({
      ...project,
      notes: project.notes.filter((note) => note.id !== noteId),
      highlights: project.highlights.flatMap((highlight) => {
        if (!highlight.noteIds.includes(noteId)) {
          return [highlight];
        }

        const noteIds = highlight.noteIds.filter((id) => id !== noteId);
        return noteIds.length === 0 ? [] : [{ ...highlight, noteIds }];
      })
    }));
    setExpandedNoteIds((current) => current.filter((id) => id !== noteId));
    setRevealedNoteIds((current) => current.filter((id) => id !== noteId));
  };

  /** Toggles the sidebar while preserving and restoring the workspace panel state. */
  const toggleSidebar = () => {
    if (sidebarOpen) {
      setSidebarOpen(false);
      if (workspaceMode === "graph") {
        setChatOpen(true);
        setNotesOpen(false);
      } else {
        setChatOpen(workspaceBeforeSidebar.current.chatOpen);
        setNotesOpen(workspaceBeforeSidebar.current.notesOpen);
      }
      return;
    }

    if (workspaceMode === "graph") {
      setSidebarOpen(true);
      setChatOpen(true);
      setNotesOpen(false);
      return;
    }

    workspaceBeforeSidebar.current = { chatOpen, notesOpen };
    setSidebarOpen(true);
    setChatOpen(false);
    setNotesOpen(false);
  };

  /** Closes project navigation and reveals both study panels after a successful PDF upload. */
  const openWorkspaceAfterUpload = () => {
    workspaceBeforeSidebar.current = { chatOpen: true, notesOpen: true };
    textPanelVisibility.current = { chatOpen: true, notesOpen: true };
    setWorkspaceMode("text");
    setSidebarOpen(false);
    setChatOpen(true);
    setNotesOpen(true);
  };

  /** Activates a project in Text mode so graph-only layout never leaks across projects. */
  const selectProject = (projectId: string) => {
    changeWorkspaceMode("text");
    setActiveProjectId(projectId);
    setProjectLimitMessage(undefined);
  };

  const graphContentHash = workspaceMode === "graph" ? activeProject?.contentHash : undefined;
  const graphMode = graphContentHash !== undefined;
  const chatVisible = graphMode || chatOpen;

  return (
    <div className={`app-shell ${sidebarOpen ? "sidebar-is-open" : ""}`}>
      {sidebarOpen && (
        <Sidebar
          projects={projects}
          activeProjectId={activeProjectId}
          limitMessage={projectLimitMessage}
          onClose={toggleSidebar}
          onCreateProject={createProject}
          onDeleteProject={deleteProject}
          onSelectProject={selectProject}
        />
      )}

      <section className="app-content">
        <button
          className="icon-button floating-sidebar-toggle"
          type="button"
          aria-label={sidebarOpen ? "Close project sidebar" : "Open project sidebar"}
          aria-expanded={sidebarOpen}
          onClick={toggleSidebar}
        >
          <span className="hamburger" aria-hidden="true"><i /><i /><i /></span>
        </button>

        <header className="workspace-header">
          <div className="min-w-0">
            <p className="panel-eyebrow">{activeProject?.fileName === undefined ? "Project" : "Reading"}</p>
            <h1 className="truncate">{activeProject?.fileName ?? activeProject?.title ?? "No project selected"}</h1>
          </div>
          <div className="workspace-header-actions">
            {activeProject?.contentHash !== undefined && (
              <div className="workspace-mode-switch" role="group" aria-label="Workspace view">
                <button
                  className={workspaceMode === "text" ? "is-active" : ""}
                  type="button"
                  aria-pressed={workspaceMode === "text"}
                  onClick={() => changeWorkspaceMode("text")}
                >Texto</button>
                <button
                  className={workspaceMode === "graph" ? "is-active" : ""}
                  type="button"
                  aria-pressed={workspaceMode === "graph"}
                  onClick={() => changeWorkspaceMode("graph")}
                >Grafo</button>
              </div>
            )}
            {activeProject?.pageCount !== undefined && (
              <span className="workspace-page-count">{activeProject.pageCount} pages</span>
            )}
          </div>
        </header>

        <div
          className="workspace-grid"
          data-view={graphMode ? "graph" : "text"}
          data-chat={chatVisible ? "open" : "closed"}
          data-notes={!graphMode && notesOpen ? "open" : "closed"}
        >
          {chatVisible
            ? (
                <Chat
                  project={activeProject}
                  contextMode={graphMode ? "graph" : "text"}
                  collapsible={!graphMode}
                  onClose={() => setChatOpen(false)}
                  onUpdateProject={updateProject}
                />
              )
            : !notesOpen && <div className="workspace-spacer workspace-spacer-left" aria-hidden="true" />}

          {!graphMode && !chatOpen && (
            <button
              className="panel-reopen panel-reopen-left"
              type="button"
              aria-label="Open chat panel"
              onClick={() => setChatOpen(true)}
            >
              <span aria-hidden="true">›</span>
            </button>
          )}

          {graphMode
            ? <KnowledgeGraphWorkspace contentHash={graphContentHash} />
            : (
                <ArtifactWorkspace
                  project={activeProject}
                  notesOpen={notesOpen}
                  onCreateProject={createProject}
                  onOpenNotes={openAssociatedNotes}
                  onPdfUploaded={openWorkspaceAfterUpload}
                  onUpdateProject={updateProject}
                />
              )}

          {!graphMode && !notesOpen && (
            <button
              className="panel-reopen panel-reopen-right"
              type="button"
              aria-label="Open notes panel"
              onClick={() => setNotesOpen(true)}
            >
              <span aria-hidden="true">‹</span>
            </button>
          )}

          {!graphMode && (notesOpen
            ? (
                <NotesPanel
                  project={activeProject}
                  expandedNoteIds={expandedNoteIds}
                  revealedNoteIds={revealedNoteIds}
                  onClose={() => setNotesOpen(false)}
                  onDeleteNote={deleteNote}
                  onToggleNote={toggleNote}
                  onUpdateNoteContent={updateNoteContent}
                  onUpdateNoteTitle={updateNoteTitle}
                />
              )
            : !chatOpen && <div className="workspace-spacer workspace-spacer-right" aria-hidden="true" />)}
        </div>
      </section>
    </div>
  );
}
