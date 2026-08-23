"""Unit tests for deterministic canonical document construction."""

import pytest

from proxus_document_processor.document_service import (
    DocumentProcessingError,
    DocumentProcessor,
    build_canonical_document,
    normalize_page_text,
    utf16_length,
)


def test_normalization_is_conservative_and_deterministic() -> None:
    """WHAT: Verifies conservative and deterministic page-text normalization.

    HOW:
    1. Builds text with decomposed Unicode, NBSP, mixed line endings, and trailing spaces.
    2. Normalizes the source with the canonical page-text function.
    3. Verifies the exact NFC-normalized output without additional semantic cleanup.
    """
    source = "  Cafe\u0301\u00a0  \r\nSecond\t \rThird  \n"

    assert normalize_page_text(source) == "Café\nSecond\nThird"


def test_canonical_pages_compose_with_utf16_offsets() -> None:
    """WHAT: Verifies canonical composition and JavaScript-compatible UTF-16 page offsets.

    HOW:
    1. Builds a canonical document from an emoji page, an empty page, and a padded text page.
    2. Verifies the emoji length in UTF-16 code units and the full-text page composition.
    3. Verifies the expected start and end offsets for every normalized page.
    4. Slices the full text with each offset pair and verifies that it reproduces the page text.
    """
    document = build_canonical_document(["A😀B", "", " C "], "a" * 64)

    assert utf16_length("A😀B") == 4
    assert document.text == "\n\n".join(page.text for page in document.pages)
    assert [(page.start_offset, page.end_offset) for page in document.pages] == [
        (0, 4),
        (6, 6),
        (8, 9),
    ]
    assert all(
        _utf16_slice(document.text, page.start_offset, page.end_offset) == page.text
        for page in document.pages
    )


def test_empty_document_is_rejected() -> None:
    """WHAT: Verifies that a document with no selectable text on any page is rejected.

    HOW:
    1. Supplies pages containing only empty text, spaces, and line endings.
    2. Builds the canonical document while capturing the processing error.
    3. Verifies the error message and the PDF_NO_SELECTABLE_TEXT code.
    """
    with pytest.raises(DocumentProcessingError, match="no selectable text") as captured:
        build_canonical_document(["", " \r\n "], "a" * 64)

    assert captured.value.code == "PDF_NO_SELECTABLE_TEXT"


def test_rejects_bytes_above_configured_limit_before_conversion() -> None:
    """WHAT: Verifies that oversized input is rejected before document conversion.

    HOW:
    1. Creates a document processor configured with a three-byte limit.
    2. Attempts to extract a four-byte payload while capturing the processing error.
    3. Verifies that the processor reports the PDF_TOO_LARGE code.
    """
    processor = DocumentProcessor(max_pdf_bytes=3)

    with pytest.raises(DocumentProcessingError) as captured:
        processor.extract(b"four")

    assert captured.value.code == "PDF_TOO_LARGE"


def _utf16_slice(value: str, start_offset: int, end_offset: int) -> str:
    """Slice a Python string using JavaScript-compatible UTF-16 code-unit offsets."""
    encoded = value.encode("utf-16-le")
    return encoded[start_offset * 2 : end_offset * 2].decode("utf-16-le")
