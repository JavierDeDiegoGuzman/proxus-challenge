import { Streamdown } from "streamdown";

interface MarkdownContentProps {
  readonly content: string;
  readonly isStreaming?: boolean;
}

/** Renders untrusted Markdown safely in static or incomplete streaming mode. */
export function MarkdownContent({
  content,
  isStreaming = false
}: MarkdownContentProps) {
  return (
    <Streamdown
      className="markdown-content"
      controls={false}
      disallowedElements={["img"]}
      mode={isStreaming ? "streaming" : "static"}
      skipHtml
    >
      {content}
    </Streamdown>
  );
}
