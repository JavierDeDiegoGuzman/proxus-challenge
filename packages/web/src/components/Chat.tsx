import { useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { PdfProject } from "../App.tsx";

interface ChatProps {
  readonly project: PdfProject | undefined;
  readonly onClose: () => void;
}

interface ChatMessage {
  readonly id: string;
  readonly role: "assistant" | "user";
  readonly content: string;
}

/** Provides a lightweight, project-scoped chat using temporary demo responses. */
export function Chat({ project, onClose }: ChatProps) {
  const [input, setInput] = useState("");
  const [messagesByProject, setMessagesByProject] = useState<Record<string, readonly ChatMessage[]>>({});
  const projectKey = project?.id ?? "no-project";
  const messages = messagesByProject[projectKey] ?? initialMessages(project);

  /** Adds the user's question and a deterministic placeholder tutor response. */
  const submit = () => {
    const question = input.trim();
    if (question.length === 0 || project === undefined) {
      return;
    }

    const nextMessages: readonly ChatMessage[] = [
      ...messages,
      { id: crypto.randomUUID(), role: "user", content: question },
      { id: crypto.randomUUID(), role: "assistant", content: dummyReply(project, question) }
    ];
    setMessagesByProject((current) => ({ ...current, [projectKey]: nextMessages }));
    setInput("");
  };

  /**
   * Sends the current message on Enter while preserving Shift+Enter for line breaks.
   *
   * @param event - Keyboard event emitted by the chat composer.
   */
  const handleComposerKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <aside className="side-panel chat-panel" aria-label="PDF chat">
      <button className="panel-collapse panel-collapse-right" type="button" aria-label="Close chat panel" onClick={onClose}>
        <span aria-hidden="true">‹</span>
      </button>

      <header className="panel-header">
        <h2>Chatea con ProxIA</h2>
      </header>

      <div className="chat-messages" aria-live="polite">
        {messages.map((message) => (
          <article className={`chat-message ${message.role}`} key={message.id}>
            {message.role === "assistant" && <span className="assistant-avatar" aria-hidden="true">P</span>}
            <p>{message.content}</p>
          </article>
        ))}
      </div>

      <form
        className="chat-composer"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label className="sr-only" htmlFor="chat-question">Ask a question about this PDF</label>
        <textarea
          id="chat-question"
          value={input}
          rows={2}
          disabled={project === undefined}
          placeholder={project?.text === undefined ? "Upload a PDF to ask questions…" : "Ask about this PDF…"}
          onChange={(event) => setInput(event.currentTarget.value)}
          onKeyDown={handleComposerKeyDown}
        />
        <button type="submit" aria-label="Send message" disabled={input.trim().length === 0 || project === undefined}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="m5 12 14-7-4 14-3-6-7-1Z" strokeLinejoin="round" />
          </svg>
        </button>
      </form>
    </aside>
  );
}

/** Builds the initial assistant prompt for the selected project. */
function initialMessages(project: PdfProject | undefined): readonly ChatMessage[] {
  if (project === undefined) {
    return [{ id: "welcome", role: "assistant", content: "Create a project to start a conversation." }];
  }

  if (project.text === undefined) {
    return [{ id: "welcome", role: "assistant", content: "Upload a PDF and I’ll help you explore it." }];
  }

  return [{
    id: "welcome",
    role: "assistant",
    content: `I’m ready to help with “${project.title}”. Ask for an explanation, example, or quick check.`
  }];
}

/** Returns temporary copy that makes the future backend handoff visible in the interface. */
function dummyReply(project: PdfProject, question: string): string {
  if (project.text === undefined) {
    return "Upload a PDF first so I can answer from the project material.";
  }

  return `“${question}” relates to the main ideas in ${project.title}. A connected backend will ground this answer in the selected passages.`;
}
