import type {
  CanonicalBlock,
  CanonicalListItemBlock,
  CanonicalPage,
  CanonicalTableBlock
} from "@proxus/shared";
import { Fragment, type ReactNode } from "react";
import type { HighlightColor, TextHighlight } from "../App.tsx";

interface StructuredDocumentProps {
  readonly documentText: string;
  readonly pages: readonly CanonicalPage[];
  readonly highlights: readonly TextHighlight[];
  readonly onOpenNotes: (noteIds: readonly string[]) => void;
}

interface OffsetTextProps {
  readonly documentText: string;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly highlights: readonly TextHighlight[];
  readonly onOpenNotes: (noteIds: readonly string[]) => void;
}

interface TextSegment {
  readonly start: number;
  readonly end: number;
  readonly color: HighlightColor | undefined;
  readonly noteIds: readonly string[];
}

/** Renders canonical PDF pages from their semantic blocks without duplicating document text. */
export function StructuredDocument({
  documentText,
  pages,
  highlights,
  onOpenNotes
}: StructuredDocumentProps) {
  return pages.map((page, index) => {
    const previousPage = pages[index - 1];
    // Preserve the canonical page separator in the DOM without placing it inside the visual page.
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
          <div className="document-content">
            {renderPageBlocks(page.blocks, documentText, highlights, onOpenNotes)}
          </div>
        </article>
      </Fragment>
    );
  });
}

/**
 * Renders blocks in canonical order while grouping adjacent compatible list items.
 *
 * @param blocks - Structured blocks for one canonical page.
 * @param documentText - Complete canonical document text.
 * @param highlights - Document-level highlight ranges.
 * @param onOpenNotes - Callback for opening notes associated with a highlighted segment.
 * @returns Semantic React nodes in the source reading order.
 */
function renderPageBlocks(
  blocks: readonly CanonicalBlock[],
  documentText: string,
  highlights: readonly TextHighlight[],
  onOpenNotes: (noteIds: readonly string[]) => void
): readonly ReactNode[] {
  const renderedBlocks: ReactNode[] = [];

  for (let index = 0; index < blocks.length;) {
    const block = blocks[index];
    if (block === undefined) {
      break;
    }

    if (block.type !== "listItem") {
      renderedBlocks.push(renderBlock(block, documentText, highlights, onOpenNotes));
      index += 1;
      continue;
    }

    const listItems: CanonicalListItemBlock[] = [];
    let nextIndex = index;
    while (nextIndex < blocks.length) {
      const candidate = blocks[nextIndex];
      if (
        candidate?.type !== "listItem"
        || candidate.enumerated !== block.enumerated
        || candidate.depth !== block.depth
      ) {
        break;
      }
      listItems.push(candidate);
      nextIndex += 1;
    }

    const List = block.enumerated ? "ol" : "ul";
    renderedBlocks.push(
      <List
        className="document-list"
        data-list-depth={block.depth}
        key={`list-${block.startOffset}`}
        style={{ marginInlineStart: `${Math.max(0, block.depth) * 1.25}rem` }}
      >
        {listItems.map((item) => (
          <li key={item.startOffset}>
            <OffsetText
              documentText={documentText}
              startOffset={item.startOffset}
              endOffset={item.endOffset}
              highlights={highlights}
              onOpenNotes={onOpenNotes}
            />
          </li>
        ))}
      </List>
    );
    index = nextIndex;
  }

  return renderedBlocks;
}

/**
 * Renders one non-list canonical block with its corresponding HTML semantics.
 *
 * @param block - Canonical block to render.
 * @param documentText - Complete canonical document text.
 * @param highlights - Document-level highlight ranges.
 * @param onOpenNotes - Callback for opening notes associated with a highlighted segment.
 * @returns A semantic React node for the supplied block.
 */
function renderBlock(
  block: Exclude<CanonicalBlock, CanonicalListItemBlock>,
  documentText: string,
  highlights: readonly TextHighlight[],
  onOpenNotes: (noteIds: readonly string[]) => void
): ReactNode {
  const offsetText = (
    <OffsetText
      documentText={documentText}
      startOffset={block.startOffset}
      endOffset={block.endOffset}
      highlights={highlights}
      onOpenNotes={onOpenNotes}
    />
  );

  switch (block.type) {
    case "heading": {
      const Heading = `h${Math.min(6, Math.max(1, block.level))}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
      return <Heading className="document-heading" key={block.startOffset}>{offsetText}</Heading>;
    }
    case "paragraph":
      return <p className="document-paragraph" key={block.startOffset}>{offsetText}</p>;
    case "code":
      return (
        <pre className="document-code" key={block.startOffset}>
          <code data-language={block.language ?? undefined}>{offsetText}</code>
        </pre>
      );
    case "formula":
      return <div className="document-formula" key={block.startOffset}>{offsetText}</div>;
    case "table":
      return renderTable(block, documentText, highlights, onOpenNotes);
  }
}

/**
 * Renders one canonical table using only its origin cells and span metadata.
 *
 * @param table - Canonical table block with global cell ranges.
 * @param documentText - Complete canonical document text.
 * @param highlights - Document-level highlight ranges.
 * @param onOpenNotes - Callback for opening notes associated with a highlighted segment.
 * @returns A scrollable semantic table.
 */
function renderTable(
  table: CanonicalTableBlock,
  documentText: string,
  highlights: readonly TextHighlight[],
  onOpenNotes: (noteIds: readonly string[]) => void
): ReactNode {
  return (
    <div className="document-table-scroll" key={table.startOffset}>
      <table aria-rowcount={table.rowCount} aria-colcount={table.columnCount}>
        <tbody>
          {Array.from({ length: table.rowCount }, (_, row) => (
            <tr key={row}>
              {table.cells
                .filter((cell) => cell.row === row)
                .sort((left, right) => left.column - right.column)
                .map((cell) => {
                  const Cell = cell.header ? "th" : "td";
                  return (
                    <Cell
                      key={`${cell.row}-${cell.column}`}
                      rowSpan={cell.rowSpan}
                      colSpan={cell.columnSpan}
                    >
                      <OffsetText
                        documentText={documentText}
                        startOffset={cell.startOffset}
                        endOffset={cell.endOffset}
                        highlights={highlights}
                        onOpenNotes={onOpenNotes}
                      />
                    </Cell>
                  );
                })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Renders one selectable canonical range and projects intersecting highlights onto it. */
function OffsetText({
  documentText,
  startOffset,
  endOffset,
  highlights,
  onOpenNotes
}: OffsetTextProps) {
  return (
    <span className="document-offset-text" data-start-offset={startOffset}>
      {buildTextSegments(documentText, highlights, startOffset, endOffset).map((segment) => {
        const content = documentText.slice(segment.start, segment.end);
        return segment.color === undefined
          ? <span key={`${segment.start}-${segment.end}`}>{content}</span>
          : (
              <mark
                key={`${segment.start}-${segment.end}`}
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
    </span>
  );
}

/**
 * Splits a bounded canonical range at every intersecting highlight boundary.
 *
 * @param text - Complete canonical document text.
 * @param highlights - Document-level highlighted ranges.
 * @param rangeStart - Inclusive leaf start offset.
 * @param rangeEnd - Exclusive leaf end offset.
 * @returns Renderable segments restricted to the requested canonical leaf.
 */
function buildTextSegments(
  text: string,
  highlights: readonly TextHighlight[],
  rangeStart: number,
  rangeEnd: number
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
