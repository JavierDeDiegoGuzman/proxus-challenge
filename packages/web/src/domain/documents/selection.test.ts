import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { canonicalSelectionFromOffsets } from "./selection.ts";

describe("canonicalSelectionFromOffsets", () => {
  /*
   * WHAT: Verifies that offsets identify the intended occurrence when identical passages appear more than once.
   *
   * HOW:
   * 1. Builds canonical text containing the same phrase twice.
   * 2. Supplies the UTF-16 range of the second occurrence directly.
   * 3. Confirms the returned offsets and text still point to that second occurrence without a text search.
   */
  test("keeps repeated passages tied to their canonical occurrence", () => {
    const documentText = "Repeated passage.\n\nRepeated passage.";
    const start = documentText.lastIndexOf("Repeated passage.");

    assert.deepEqual(
      canonicalSelectionFromOffsets(documentText, start, documentText.length),
      { start, end: documentText.length, text: "Repeated passage." }
    );
  });

  /*
   * WHAT: Verifies that canonical separators around a selected passage are removed from the persisted range.
   *
   * HOW:
   * 1. Builds canonical text with page-style newlines and spaces around content.
   * 2. Selects the complete string, including its surrounding whitespace.
   * 3. Confirms both offsets move inward and the authoritative slice contains only the passage.
   */
  test("trims surrounding canonical whitespace and adjusts offsets", () => {
    const documentText = "\n\n  Selected passage. \n\n";

    assert.deepEqual(
      canonicalSelectionFromOffsets(documentText, 0, documentText.length),
      { start: 4, end: 21, text: "Selected passage." }
    );
  });

  /*
   * WHAT: Verifies that selection offsets use JavaScript UTF-16 units for supplementary Unicode characters.
   *
   * HOW:
   * 1. Places an emoji, represented by a UTF-16 surrogate pair, between two ASCII characters.
   * 2. Selects the two code units occupied by the emoji.
   * 3. Confirms the exact emoji and its exclusive canonical end offset are preserved.
   */
  test("uses UTF-16 offsets for emoji", () => {
    assert.deepEqual(
      canonicalSelectionFromOffsets("A😀B", 1, 3),
      { start: 1, end: 3, text: "😀" }
    );
  });

  /*
   * WHAT: Verifies that malformed, reversed, and whitespace-only ranges cannot become stored selections.
   *
   * HOW:
   * 1. Supplies offsets outside the canonical text and a range whose start follows its end.
   * 2. Supplies a valid range containing only whitespace.
   * 3. Confirms every candidate is rejected instead of producing an inconsistent canonical slice.
   */
  test("rejects invalid and empty canonical ranges", () => {
    assert.equal(canonicalSelectionFromOffsets("Text", -1, 2), undefined);
    assert.equal(canonicalSelectionFromOffsets("Text", 3, 2), undefined);
    assert.equal(canonicalSelectionFromOffsets("Text", 0, 5), undefined);
    assert.equal(canonicalSelectionFromOffsets("  ", 0, 2), undefined);
  });
});
