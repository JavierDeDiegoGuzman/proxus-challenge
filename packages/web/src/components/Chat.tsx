import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { PdfProject, WorkspaceChatMessage, WorkspaceMode } from "../App.tsx";
import { StreamRequestError } from "../api-client/stream-ndjson.ts";
import { streamPdfChat } from "../domain/pdf-assistant/stream.ts";
import { MarkdownContent } from "./MarkdownContent.tsx";

interface ChatProps {
  readonly project: PdfProject | undefined;
  readonly contextMode: WorkspaceMode;
  readonly collapsible: boolean;
  readonly onClose: () => void;
  readonly onUpdateProject: (projectId: string, update: (project: PdfProject) => PdfProject) => void;
}

/** Provides a project-scoped PDF chat whose assistant response updates from NDJSON snapshots. */
export function Chat({ project, contextMode, collapsible, onClose, onUpdateProject }: ChatProps) {
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const messages = project?.messages ?? [];
  const visibleMessages = messages.length === 0 ? initialMessages(project) : messages;

  useEffect(() => {
    setInput("");
    setIsStreaming(false);
    return () => {
      // Project switches and panel closure must cancel provider work that no longer has a consumer.
      controllerRef.current?.abort();
    };
  }, [project?.id]);

  /** Replaces one streamed assistant message without disturbing other project state. */
  const updateAssistantMessage = (
    projectId: string,
    messageId: string,
    update: (message: WorkspaceChatMessage) => WorkspaceChatMessage
  ) => {
    onUpdateProject(projectId, (current) => ({
      ...current,
      messages: current.messages.map((message) =>
        message.id === messageId ? update(message) : message
      )
    }));
  };

  /** Sends one chat turn and replaces its assistant placeholder with cumulative stream snapshots. */
  const submit = async () => {
    const question = input.trim();
    if (
      question.length === 0
      || project === undefined
      || project.contentHash === undefined
      || isStreaming
    ) {
      return;
    }

    const projectId = project.id;
    const contentHash = project.contentHash;
    const history = project.messages
      .filter((message) => message.status === "complete")
      .map(({ role, content }) => ({ role, content }));
    const userMessage: WorkspaceChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: question,
      status: "complete"
    };
    const assistantMessage: WorkspaceChatMessage = {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "",
      status: "generating"
    };
    onUpdateProject(projectId, (current) => ({
      ...current,
      messages: [...current.messages, userMessage, assistantMessage]
    }));
    setInput("");
    setIsStreaming(true);

    const controller = new AbortController();
    controllerRef.current?.abort();
    controllerRef.current = controller;
    let completed = false;

    try {
      for await (const event of streamPdfChat({
        contentHash,
        contextMode,
        messages: history,
        input: question
      }, controller.signal)) {
        if (event.type === "output") {
          updateAssistantMessage(projectId, assistantMessage.id, (message) => ({
            ...message,
            content: event.output,
            status: "generating"
          }));
        } else if (event.type === "error") {
          updateAssistantMessage(projectId, assistantMessage.id, (message) => ({
            ...message,
            content: event.message,
            status: "error"
          }));
        } else {
          completed = true;
          updateAssistantMessage(projectId, assistantMessage.id, (message) => ({
            ...message,
            status: message.status === "error" ? "error" : "complete"
          }));
        }
      }

      if (!completed) {
        updateAssistantMessage(projectId, assistantMessage.id, (message) => ({
          ...message,
          content: "The assistant response ended unexpectedly. Please try again.",
          status: "error"
        }));
      }
    } catch (cause) {
      const message = controller.signal.aborted
        ? "Response cancelled."
        : cause instanceof StreamRequestError
          ? cause.message
          : "The AI assistant is unavailable. Please try again.";
      updateAssistantMessage(projectId, assistantMessage.id, (current) => ({
        ...current,
        content: message,
        status: "error"
      }));
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setIsStreaming(false);
      }
    }
  };

  /**
   * Sends the current message on Enter while preserving Shift+Enter for line breaks.
   *
   * @param event - Keyboard event emitted by the chat composer.
   */
  const handleComposerKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <aside className="side-panel chat-panel" aria-label="PDF chat">
      {collapsible && (
        <button className="panel-collapse panel-collapse-right" type="button" aria-label="Close chat panel" onClick={onClose}>
          <span aria-hidden="true">‹</span>
        </button>
      )}

      <header className="panel-header">
        <h2>Chatea con ProxIA</h2>
      </header>

      <div className="chat-messages" aria-live="polite">
        {visibleMessages.map((message) => (
          <article
            className={`chat-message ${message.role} ${message.status === "error" ? "is-error" : ""}`}
            key={message.id}
            aria-busy={message.status === "generating"}
          >
            {message.role === "assistant" && <span className="assistant-avatar" aria-hidden="true">P</span>}
            <div className="chat-message-content">
              <MarkdownContent
                content={message.content || (message.status === "generating" ? "Thinking…" : "")}
                isStreaming={message.status === "generating"}
              />
            </div>
          </article>
        ))}
      </div>

      <form
        className="chat-composer"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="sr-only" htmlFor="chat-question">Ask a question about this PDF</label>
        <textarea
          id="chat-question"
          value={input}
          rows={2}
          disabled={project?.contentHash === undefined || isStreaming}
          placeholder={project?.text === undefined ? "Upload a PDF to ask questions…" : "Ask about this PDF…"}
          onChange={(event) => setInput(event.currentTarget.value)}
          onKeyDown={handleComposerKeyDown}
        />
        <button
          type="submit"
          aria-label="Send message"
          disabled={input.trim().length === 0 || project?.contentHash === undefined || isStreaming}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="m5 12 14-7-4 14-3-6-7-1Z" strokeLinejoin="round" />
          </svg>
        </button>
      </form>
    </aside>
  );
}

/** Builds the initial assistant prompt for the selected project. */
function initialMessages(project: PdfProject | undefined): readonly WorkspaceChatMessage[] {
  if (project === undefined) {
    return [{
      id: "welcome",
      role: "assistant",
      content: "Create a project to start a conversation.",
      status: "complete"
    }];
  }

  if (project.text === undefined) {
    return [{
      id: "welcome",
      role: "assistant",
      content: "Upload a PDF and I’ll help you explore it.",
      status: "complete"
    }];
  }

  return [{
    id: "welcome",
    role: "assistant",
    content: `I’m ready to help with “${project.title}”. Ask for an explanation, example, or quick check.`,
    status: "complete"
  }];
}
