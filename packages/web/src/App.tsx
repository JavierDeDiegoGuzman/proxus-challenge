import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useState } from "react";
import { ArtifactWorkspace } from "./components/ArtifactWorkspace.tsx";
import { Chat } from "./components/Chat.tsx";
import { Sidebar } from "./components/Sidebar.tsx";

type Theme = "dark" | "light";

const SIDEBAR_WIDTH = 300;
const MIN_PANEL_WIDTH = 360;
const MIN_CHAT_WIDTH = 380;
const DEFAULT_PANEL_WIDTH = 520;
const PANEL_WIDTH_KEY = "proxus-panel-width";

const storedPanelWidth = () => {
  try {
    const value = Number(localStorage.getItem(PANEL_WIDTH_KEY));
    return Number.isFinite(value) && value >= MIN_PANEL_WIDTH ? value : DEFAULT_PANEL_WIDTH;
  } catch {
    return DEFAULT_PANEL_WIDTH;
  }
};

export function App() {
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  // The study panel was a fixed 460px column. A reviewer could not read a whole
  // note in it, so its width is now the student's call: drag the edge, or expand
  // it to take the chat's place and collapse it back.
  const [panelWidth, setPanelWidth] = useState(storedPanelWidth);
  const [panelExpanded, setPanelExpanded] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.classList.contains("dark") ? "dark" : "light"
  );

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(PANEL_WIDTH_KEY, String(Math.round(panelWidth)));
    } catch {
      // ignore: storage may be unavailable
    }
  }, [panelWidth]);

  const maxPanelWidth = Math.max(MIN_PANEL_WIDTH, viewportWidth - (sidebarOpen ? SIDEBAR_WIDTH : 0) - MIN_CHAT_WIDTH);
  const effectivePanelWidth = Math.min(Math.max(panelWidth, MIN_PANEL_WIDTH), maxPanelWidth);

  const toggleTheme = () => {
    setTheme((current) => {
      const next: Theme = current === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      try {
        localStorage.setItem("proxus-theme", next);
      } catch {
        // ignore: storage may be unavailable
      }
      return next;
    });
  };

  const openArtifact = useCallback((artifactId: string) => {
    setSelectedArtifactId(artifactId);
  }, []);

  const closePanel = useCallback(() => {
    setSelectedArtifactId(null);
    setPanelExpanded(false);
  }, []);

  const startResize = (event: ReactPointerEvent<HTMLElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = effectivePanelWidth;

    const onMove = (move: PointerEvent) => {
      setPanelWidth(Math.min(Math.max(startWidth + move.clientX - startX, MIN_PANEL_WIDTH), maxPanelWidth));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    // Set on the body so the cursor and the selection behave while the pointer
    // is over the chat, not only over the thin handle.
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const panelOpen = selectedArtifactId !== null;
  const chatHidden = panelOpen && panelExpanded;

  const columns = [
    sidebarOpen ? `${SIDEBAR_WIDTH}px` : null,
    panelOpen ? (panelExpanded ? "minmax(0, 1fr)" : `${effectivePanelWidth}px`) : null,
    chatHidden ? null : "minmax(0, 1fr)"
  ].filter((value): value is string => value !== null).join(" ");

  return (
    <div
      className="grid h-screen min-h-screen overflow-hidden bg-slate-950 text-slate-100"
      style={{ gridTemplateColumns: columns }}
    >
      {sidebarOpen && <Sidebar selectedArtifactId={selectedArtifactId} onSelectArtifact={openArtifact} />}
      {panelOpen && (
        <ArtifactWorkspace
          artifactId={selectedArtifactId}
          expanded={panelExpanded}
          onToggleExpanded={() => setPanelExpanded((expanded) => !expanded)}
          onResizeStart={startResize}
          onClose={closePanel}
        />
      )}
      {/* Hidden rather than unmounted while the panel is expanded: the
          conversation lives in the chat's state, and expanding a note must not
          throw it away. */}
      <div className={chatHidden ? "hidden" : "contents"}>
        <Chat
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((open) => !open)}
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenArtifact={openArtifact}
        />
      </div>
    </div>
  );
}
