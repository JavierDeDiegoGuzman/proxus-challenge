import { useMemo, useRef, useState } from "react";
import { ArtifactWorkspace, NotesPanel } from "./components/ArtifactWorkspace.tsx";
import { Chat } from "./components/Chat.tsx";
import { Sidebar } from "./components/Sidebar.tsx";

export type NoteAction = "Summarize" | "Expand" | "Simplify";
export type HighlightColor = "yellow" | "green" | "pink" | "blue";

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
  readonly quote: string;
  readonly content: string;
}

export interface PdfProject {
  readonly id: string;
  readonly title: string;
  readonly fileName?: string;
  readonly pageCount?: number;
  readonly text?: string;
  readonly highlights: readonly TextHighlight[];
  readonly notes: readonly WorkspaceNote[];
}

const SAMPLE_TEXT = `Cellular respiration: how cells release energy

Cellular respiration is the series of metabolic reactions that cells use to convert the chemical energy stored in nutrients into adenosine triphosphate (ATP). ATP then supplies usable energy for transport, movement, biosynthesis, and other cellular work.

Most aerobic respiration begins with glycolysis in the cytoplasm. One molecule of glucose is split into two molecules of pyruvate, producing a small amount of ATP and reduced electron carriers. Glycolysis does not require oxygen directly.

Pyruvate oxidation and the citric acid cycle take place in the mitochondrial matrix. Carbon atoms leave the pathway as carbon dioxide while high-energy electrons are transferred to NADH and FADH₂. These carriers deliver electrons to the inner mitochondrial membrane.

The electron transport chain uses the energy of those electrons to pump protons across the membrane. The resulting electrochemical gradient powers ATP synthase. Oxygen accepts the electrons at the end of the chain and combines with protons to form water.

Chemiosmosis explains how a proton gradient can drive ATP production. Together, the electron transport chain and chemiosmosis account for most of the ATP generated during aerobic cellular respiration.`;

const SAMPLE_NOTE_ID = "sample-note";
const SAMPLE_NOTE_QUOTE = "Cellular respiration is the series of metabolic reactions that cells use to convert the chemical energy stored in nutrients into adenosine triphosphate (ATP).";

const INITIAL_PROJECTS: readonly PdfProject[] = [
  {
    id: "cellular-respiration",
    title: "Cellular respiration",
    fileName: "cellular-respiration.pdf",
    pageCount: 12,
    text: SAMPLE_TEXT,
    highlights: [{
      id: "sample-highlight",
      start: SAMPLE_TEXT.indexOf(SAMPLE_NOTE_QUOTE),
      end: SAMPLE_TEXT.indexOf(SAMPLE_NOTE_QUOTE) + SAMPLE_NOTE_QUOTE.length,
      color: "yellow",
      noteIds: [SAMPLE_NOTE_ID]
    }],
    notes: [
      {
        id: SAMPLE_NOTE_ID,
        action: "Summarize",
        quote: SAMPLE_NOTE_QUOTE,
        content: "Cells convert energy from nutrients into ATP through glycolysis, the citric acid cycle, and oxidative phosphorylation."
      }
    ]
  },
  {
    id: "organic-chemistry",
    title: "Organic chemistry",
    highlights: [],
    notes: []
  },
  {
    id: "european-history",
    title: "European history",
    highlights: [],
    notes: []
  }
];

/** Coordinates project state and the responsive PDF study workspace. */
export function App() {
  const [projects, setProjects] = useState<readonly PdfProject[]>(INITIAL_PROJECTS);
  const [activeProjectId, setActiveProjectId] = useState(INITIAL_PROJECTS[0]?.id ?? null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [chatOpen, setChatOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [expandedNoteIds, setExpandedNoteIds] = useState<readonly string[]>([]);
  const [revealedNoteIds, setRevealedNoteIds] = useState<readonly string[]>([]);
  const [projectLimitMessage, setProjectLimitMessage] = useState<string>();
  const workspaceBeforeSidebar = useRef({ chatOpen: true, notesOpen: true });

  const activeProject = useMemo(
    () => projects.find((project) => project.id === activeProjectId),
    [activeProjectId, projects]
  );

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
      notes: []
    };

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
      setChatOpen(workspaceBeforeSidebar.current.chatOpen);
      setNotesOpen(workspaceBeforeSidebar.current.notesOpen);
      return;
    }

    workspaceBeforeSidebar.current = { chatOpen, notesOpen };
    setSidebarOpen(true);
    setChatOpen(false);
    setNotesOpen(false);
  };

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
          onSelectProject={(projectId) => {
            setActiveProjectId(projectId);
            setProjectLimitMessage(undefined);
          }}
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
          {activeProject?.pageCount !== undefined && <span>{activeProject.pageCount} pages</span>}
        </header>

        <div
          className="workspace-grid"
          data-chat={chatOpen ? "open" : "closed"}
          data-notes={notesOpen ? "open" : "closed"}
        >
          {chatOpen
            ? <Chat project={activeProject} onClose={() => setChatOpen(false)} />
            : !notesOpen && <div className="workspace-spacer workspace-spacer-left" aria-hidden="true" />}

          {!chatOpen && (
            <button
              className="panel-reopen panel-reopen-left"
              type="button"
              aria-label="Open chat panel"
              onClick={() => setChatOpen(true)}
            >
              <span aria-hidden="true">›</span>
            </button>
          )}

          <ArtifactWorkspace
            project={activeProject}
            onCreateProject={createProject}
            onOpenNotes={openAssociatedNotes}
            onUpdateProject={updateProject}
          />

          {!notesOpen && (
            <button
              className="panel-reopen panel-reopen-right"
              type="button"
              aria-label="Open notes panel"
              onClick={() => setNotesOpen(true)}
            >
              <span aria-hidden="true">‹</span>
            </button>
          )}

          {notesOpen
            ? (
                <NotesPanel
                  project={activeProject}
                  expandedNoteIds={expandedNoteIds}
                  revealedNoteIds={revealedNoteIds}
                  onClose={() => setNotesOpen(false)}
                  onDeleteNote={deleteNote}
                  onToggleNote={toggleNote}
                />
              )
            : !chatOpen && <div className="workspace-spacer workspace-spacer-right" aria-hidden="true" />}
        </div>
      </section>
    </div>
  );
}
