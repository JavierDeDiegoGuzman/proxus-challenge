export interface CanonicalSelection {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/**
 * Resolves and trims a selection against the canonical UTF-16 document text.
 *
 * @param documentText - Complete canonical document text.
 * @param startOffset - Inclusive UTF-16 offset supplied by the rendered selection.
 * @param endOffset - Exclusive UTF-16 offset supplied by the rendered selection.
 * @returns The exact canonical slice, or `undefined` when the range is invalid or empty.
 */
export function canonicalSelectionFromOffsets(
  documentText: string,
  startOffset: number,
  endOffset: number
): CanonicalSelection | undefined {
  if (
    !Number.isSafeInteger(startOffset)
    || !Number.isSafeInteger(endOffset)
    || startOffset < 0
    || endOffset > documentText.length
    || startOffset >= endOffset
  ) {
    return undefined;
  }

  const rawText = documentText.slice(startOffset, endOffset);
  // Adjust both canonical offsets with UTF-16 lengths so stored ranges exclude surrounding separators.
  const leadingWhitespaceLength = rawText.length - rawText.trimStart().length;
  const trailingWhitespaceLength = rawText.length - rawText.trimEnd().length;
  const start = startOffset + leadingWhitespaceLength;
  const end = endOffset - trailingWhitespaceLength;

  if (start >= end) {
    return undefined;
  }

  return { start, end, text: documentText.slice(start, end) };
}
