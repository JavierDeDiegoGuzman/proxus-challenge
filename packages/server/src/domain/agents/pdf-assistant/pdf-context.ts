import type {
  CanonicalDocument,
  CanonicalPage
} from "@proxus/shared";
import { Data, Effect } from "effect";

export const MIN_PDF_SELECTION_WORDS = 15;
export const MAX_PDF_SELECTION_WORDS = 250;

export class InvalidPdfSelection extends Data.TaggedError("InvalidPdfSelection")<{
  readonly reason: string;
  readonly wordCount?: number;
}> {}

export interface PdfSelectionContext {
  readonly selection: string;
  readonly selectionWordCount: number;
  readonly intersectingPages: readonly CanonicalPage[];
  readonly contextPages: readonly CanonicalPage[];
}

/** Counts words using the same deterministic whitespace rule as the PDF selection boundary. */
export function countPdfWords(text: string): number {
  const trimmed = text.trim();
  return trimmed.length === 0 ? 0 : trimmed.split(/\s+/u).length;
}

/**
 * Formats canonical page ranges for a prompt without recreating persistent page-text copies.
 *
 * @param document - Authoritative canonical document text and page metadata.
 * @param pages - Ordered page ranges to include in the prompt.
 */
export function formatPdfPages(
  document: CanonicalDocument,
  pages: readonly CanonicalPage[]
): string {
  return pages.map((page) => [
    `<<<PDF PAGE ${page.pageNumber}>>>`,
    document.text.slice(page.startOffset, page.endOffset),
    `<<<END PDF PAGE ${page.pageNumber}>>>`
  ].join("\n")).join("\n\n");
}

/**
 * Resolves and validates an authoritative PDF selection and its deterministic local page window.
 *
 * @param document - Canonical document loaded from the backend repository.
 * @param startOffset - Inclusive UTF-16 code-unit offset supplied by the browser.
 * @param endOffset - Exclusive UTF-16 code-unit offset supplied by the browser.
 */
export function resolvePdfSelection(
  document: CanonicalDocument,
  startOffset: number,
  endOffset: number
): Effect.Effect<PdfSelectionContext, InvalidPdfSelection> {
  return Effect.gen(function* () {
    if (
      !Number.isSafeInteger(startOffset)
      || !Number.isSafeInteger(endOffset)
      || startOffset < 0
      || endOffset <= startOffset
      || endOffset > document.text.length
    ) {
      return yield* new InvalidPdfSelection({ reason: "The selection offsets are invalid." });
    }

    const selection = document.text.slice(startOffset, endOffset);
    const selectionWordCount = countPdfWords(selection);
    if (
      selectionWordCount < MIN_PDF_SELECTION_WORDS
      || selectionWordCount > MAX_PDF_SELECTION_WORDS
    ) {
      return yield* new InvalidPdfSelection({
        reason: `The selection must contain between ${MIN_PDF_SELECTION_WORDS} and ${MAX_PDF_SELECTION_WORDS} words.`,
        wordCount: selectionWordCount
      });
    }

    const intersectingPages = document.pages.filter((page) =>
      startOffset < page.endOffset && endOffset > page.startOffset
    );
    const firstPage = intersectingPages[0];
    const lastPage = intersectingPages.at(-1);
    if (firstPage === undefined || lastPage === undefined) {
      return yield* new InvalidPdfSelection({ reason: "The selection does not intersect a document page." });
    }

    const firstIndex = document.pages.indexOf(firstPage);
    const lastIndex = document.pages.indexOf(lastPage);
    const contextStart = intersectingPages.length === 1 ? Math.max(0, firstIndex - 1) : firstIndex;
    const contextEnd = Math.min(document.pages.length, lastIndex + 2);

    return {
      selection,
      selectionWordCount,
      intersectingPages,
      contextPages: document.pages.slice(contextStart, contextEnd)
    };
  });
}
