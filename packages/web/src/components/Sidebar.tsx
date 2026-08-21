import type { PdfProject } from "../App.tsx";

interface SidebarProps {
  readonly projects: readonly PdfProject[];
  readonly activeProjectId: string | null;
  readonly limitMessage: string | undefined;
  readonly onClose: () => void;
  readonly onCreateProject: () => void;
  readonly onDeleteProject: (projectId: string) => void;
  readonly onSelectProject: (projectId: string) => void;
}

/** Displays project navigation and project-level actions. */
export function Sidebar({
  projects,
  activeProjectId,
  limitMessage,
  onClose,
  onCreateProject,
  onDeleteProject,
  onSelectProject
}: SidebarProps) {
  return (
    <aside className="project-sidebar">
      <div className="sidebar-brand">
        <div className="brand-mark" aria-hidden="true">P</div>
        <div>
          <strong className="block text-[#1F2937]">Proxus</strong>
          <span className="text-sm text-[#52606D]">Learning workspace</span>
        </div>
        <button className="sidebar-close" type="button" aria-label="Close project sidebar" onClick={onClose}>×</button>
      </div>

      <button className="new-project-button" type="button" onClick={onCreateProject}>
        <span aria-hidden="true">＋</span>
        New project
      </button>

      {limitMessage !== undefined && (
        <p className="limit-message" role="alert">{limitMessage}</p>
      )}

      <div className="sidebar-section-heading">
        <h2>Your projects</h2>
        <span>{projects.length}/10</span>
      </div>

      <nav className="project-list" aria-label="Projects">
        {projects.length === 0
          ? <p className="empty-list">Create a project to begin studying.</p>
          : projects.map((project) => (
              <div
                className={`project-card ${activeProjectId === project.id ? "is-active" : ""}`}
                key={project.id}
              >
                <button
                  className="project-card-main"
                  type="button"
                  onClick={() => onSelectProject(project.id)}
                >
                  <span className="project-file-icon" aria-hidden="true">PDF</span>
                  <span className="min-w-0">
                    <strong>{project.title}</strong>
                    <small>
                      {project.fileName === undefined
                        ? "Waiting for PDF"
                        : `${project.pageCount ?? 0} pages · ${project.notes.length} notes`}
                    </small>
                  </span>
                </button>
                <button
                  className="delete-project-button"
                  type="button"
                  aria-label={`Delete ${project.title}`}
                  onClick={() => onDeleteProject(project.id)}
                >
                  <TrashIcon />
                </button>
              </div>
            ))}
      </nav>

      <p className="sidebar-footnote">Projects are stored for this browser session.</p>
    </aside>
  );
}

/** Renders the shared trash icon used by destructive project actions. */
function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5m4-5v5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
