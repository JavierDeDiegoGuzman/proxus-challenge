import { useEffect, useRef, useState } from "react";
import { Chat } from "./components/Chat.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { TopicWorkspace } from "./components/TopicWorkspace.tsx";
import { DailyClosePanel } from "./components/DailyClosePanel.tsx";
import { PendingDailyCloseDialog } from "./components/PendingDailyCloseDialog.tsx";
import { FinalExamWorkspace } from "./components/FinalExamWorkspace.tsx";
import { useActiveStudyTime } from "./domain/daily-close/active-study-time.ts";

export function App() {
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(() =>
    localStorage.getItem("proxus:selected-topic"),
  );
  const [selectedPhase, setSelectedPhase] = useState(() =>
    Number(localStorage.getItem("proxus:selected-phase") ?? "4"),
  );
  const [chatOpen, setChatOpen] = useState(false);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const navigationClose = useRef<HTMLButtonElement>(null);
  const [focusMode, setFocusMode] = useState(
    () => localStorage.getItem("proxus:focus-mode") === "true",
  );
  const [dailyCloseRequested, setDailyCloseRequested] = useState(false);
  const [finalExam, setFinalExam] = useState(false);
  const [ritualContext, setRitualContext] = useState<{
    id: string;
    phase: number;
  } | null>(null);
  const [lastStudy, setLastStudy] = useState<{
    id: string;
    phase: number;
  } | null>(() => {
    try {
      const raw = localStorage.getItem("proxus:last-study");
      return raw === null ? null : (JSON.parse(raw) as { id: string; phase: number });
    } catch {
      return null;
    }
  });
  const hasWorkspace = selectedTopicId !== null;
  const activeStudy = useActiveStudyTime(
    hasWorkspace || chatOpen,
    dailyCloseRequested || ritualContext !== null,
  );
  const panelContext =
    ritualContext ??
    (selectedTopicId === null ? null : { id: selectedTopicId, phase: selectedPhase });
  useEffect(() => {
    localStorage.setItem("proxus:focus-mode", String(focusMode));
  }, [focusMode]);
  useEffect(() => {
    if (!navigationOpen) return;
    navigationClose.current?.focus();
    const escape = (event: KeyboardEvent) => event.key === "Escape" && setNavigationOpen(false);
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [navigationOpen]);
  const selectTopic = (id: string, phase: number) => {
    localStorage.setItem("proxus:selected-topic", id);
    localStorage.setItem("proxus:selected-phase", String(phase));
    setSelectedTopicId(id);
    setSelectedPhase(phase);
    setChatOpen(false);
    const context = { id, phase };
    localStorage.setItem("proxus:last-study", JSON.stringify(context));
    setLastStudy(context);
  };
  const closeWorkspace = () => {
    localStorage.removeItem("proxus:selected-topic");
    setSelectedTopicId(null);
  };
  const materialRemoved = (topicIds: readonly string[]) => {
    if (selectedTopicId !== null && topicIds.includes(selectedTopicId)) closeWorkspace();
  };
  const resumePhase = (nextPhase: number) => {
    localStorage.setItem("proxus:selected-phase", String(nextPhase));
    setSelectedPhase(nextPhase);
    if (selectedTopicId !== null) {
      const context = { id: selectedTopicId, phase: nextPhase };
      localStorage.setItem("proxus:last-study", JSON.stringify(context));
      setLastStudy(context);
    }
  };
  const openRitual = () => {
    const context =
      selectedTopicId === null ? lastStudy : { id: selectedTopicId, phase: selectedPhase };
    if (context !== null) {
      setRitualContext(context);
      setDailyCloseRequested(true);
    }
  };

  return (
    <div
      className="app-shell grid h-screen min-h-screen overflow-hidden bg-slate-950 text-slate-100"
      style={{
        gridTemplateColumns: focusMode && hasWorkspace ? "minmax(0, 1fr)" : "340px minmax(0, 1fr)",
      }}
    >
      <button
        className="mobile-menu fixed left-4 top-4 z-50 grid size-11 place-items-center rounded-xl border border-slate-700 bg-slate-900 text-slate-100 shadow-lg"
        type="button"
        aria-label="Abrir navegación"
        aria-expanded={navigationOpen}
        onClick={() => setNavigationOpen(true)}
      >
        <MenuIcon />
      </button>
      <div className={`desktop-sidebar ${focusMode && hasWorkspace ? "hidden" : "min-w-0"}`}>
        <Sidebar
          selectedTopicId={selectedTopicId}
          selectedPhase={selectedPhase}
          onMaterialRemoved={materialRemoved}
          onSelectPhase={(id, phase) => {
            setFinalExam(false);
            selectTopic(id, phase);
            setNavigationOpen(false);
          }}
          onFinalExam={() => {
            setFinalExam(true);
            setChatOpen(false);
            setNavigationOpen(false);
          }}
        />
      </div>
      {navigationOpen && (
        <div
          className="mobile-navigation fixed inset-0 z-[100] bg-slate-950/45 backdrop-blur-sm"
          role="presentation"
          onMouseDown={() => setNavigationOpen(false)}
        >
          <aside
            className="mobile-navigation-panel h-[100dvh] w-[min(22rem,calc(100vw-2rem))]"
            role="dialog"
            aria-modal="true"
            aria-label="Navegación de estudio"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              ref={navigationClose}
              className="absolute right-3 top-3 grid size-11 place-items-center rounded-xl border border-slate-700 bg-slate-900 text-slate-100"
              type="button"
              aria-label="Cerrar navegación"
              onClick={() => setNavigationOpen(false)}
            >
              ×
            </button>
            <Sidebar
              selectedTopicId={selectedTopicId}
              selectedPhase={selectedPhase}
              onMaterialRemoved={materialRemoved}
              onSelectPhase={(id, phase) => {
                setFinalExam(false);
                selectTopic(id, phase);
                setNavigationOpen(false);
              }}
              onFinalExam={() => {
                setFinalExam(true);
                setChatOpen(false);
                setNavigationOpen(false);
              }}
            />
          </aside>
        </div>
      )}
      {finalExam && <FinalExamWorkspace onClose={() => setFinalExam(false)} />}
      {!finalExam && selectedTopicId !== null && (
        <TopicWorkspace
          topicId={selectedTopicId}
          phase={selectedPhase}
          onClose={closeWorkspace}
          actions={
            <WorkspaceActions
              focusMode={focusMode}
              onToggleFocus={() => setFocusMode((current) => !current)}
              onFinish={openRitual}
            />
          }
        />
      )}
      {hasWorkspace && (
        <button
          className={`fixed right-5 top-5 z-50 rounded-full bg-violet-500 px-4 py-2 font-semibold text-white shadow-lg ${focusMode ? "focus-chrome-muted focus-chrome-exit focus-chat-muted" : ""}`}
          type="button"
          onClick={() => setChatOpen((open) => !open)}
        >
          {chatOpen ? "Cerrar chat" : "Chat"}
        </button>
      )}
      {panelContext !== null && (
        <DailyClosePanel
          topicId={panelContext.id}
          phase={panelContext.phase}
          activity={activeStudy}
          onDismiss={() => {
            setDailyCloseRequested(false);
            setRitualContext(null);
          }}
          onResume={resumePhase}
          openFromHeader={dailyCloseRequested}
          onHeaderOpenHandled={() => setDailyCloseRequested(false)}
        />
      )}
      {(!hasWorkspace || chatOpen) && (
        <div
          className={
            hasWorkspace
              ? "chat-overlay fixed inset-y-0 right-0 z-40 w-full max-w-xl shadow-2xl md:w-[480px]"
              : "min-w-0"
          }
        >
          <Chat
            presentation={hasWorkspace ? "overlay" : "main"}
            canFinish={!hasWorkspace && lastStudy !== null}
            onFinish={openRitual}
          />
        </div>
      )}
      <PendingDailyCloseDialog />
    </div>
  );
}

function WorkspaceActions({
  focusMode,
  onToggleFocus,
  onFinish,
}: {
  readonly focusMode: boolean;
  readonly onToggleFocus: () => void;
  readonly onFinish: () => void;
}) {
  return (
    <header
      className={`flex justify-center border-b px-8 py-4 ${focusMode ? "sticky top-0 z-30 border-transparent" : "border-slate-800"}`}
    >
      <div
        className={`flex items-center gap-1 rounded-2xl border border-slate-800 bg-slate-900 p-1.5 shadow-sm ${focusMode ? "focus-chrome-muted focus-actions-muted" : ""}`}
      >
        <button
          aria-pressed={focusMode}
          className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-colors ${focusMode ? "bg-violet-500 text-white" : "text-slate-200 hover:bg-slate-950/60"}`}
          type="button"
          onClick={onToggleFocus}
        >
          <FocusIcon />
          Concentración
        </button>
        <button
          className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-slate-400 transition-colors hover:bg-slate-950/60 hover:text-slate-200"
          type="button"
          onClick={onFinish}
        >
          <FinishIcon />
          Terminar por hoy
        </button>
      </div>
    </header>
  );
}

function FocusIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-4"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <circle cx="12" cy="12" r="3" />
      <path
        strokeLinecap="round"
        d="M12 2v3m0 14v3M2 12h3m14 0h3M4.9 4.9 7 7m10 10 2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"
      />
    </svg>
  );
}

function FinishIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-4"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="m5 12 4 4L19 6" />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-5"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}
