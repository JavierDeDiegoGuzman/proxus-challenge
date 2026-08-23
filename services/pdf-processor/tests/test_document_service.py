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
    """WHAT: Verifies the exact conservative normalization contract for Unicode composition,
    non-breaking spaces, mixed line endings, trailing whitespace, and outer whitespace.

    HOW:
    1. Builds one source containing decomposed "é", NBSP, CRLF, standalone CR, tabs, trailing
       spaces, and leading/trailing page whitespace.
    2. Passes that source through normalize_page_text once.
    3. Verifies the exact output "Café\nSecond\nThird".
    4. The exact equality proves normalization is deterministic and does not rewrite words,
       punctuation, or line content beyond the documented whitespace rules.
    """
    source = "  Cafe\u0301\u00a0  \r\nSecond\t \rThird  \n"

    assert normalize_page_text(source) == "Café\nSecond\nThird"


def test_canonical_pages_compose_with_utf16_offsets() -> None:
    """WHAT: Verifies that canonical full text is composed only from normalized page text and that
    every page range uses JavaScript-compatible UTF-16 code units, including emoji and empty pages.

    HOW:
    1. Builds a document from "A😀B", an empty page, and a padded " C " page.
    2. Lets canonicalization trim page three and join all pages with two-newline separators.
    3. Verifies that "A😀B" occupies four UTF-16 code units although Python counts three symbols.
    4. Verifies full text equals the separator-joined canonical pages.
    5. Verifies exact ranges (0,4), (6,6), and (8,9), including separator widths and the empty page.
    6. Slices full text by every public range and verifies that each slice reproduces its page text.
    """
    document = build_canonical_document(["A😀B", "", " C "], "a" * 64)

    assert utf16_length("A😀B") == 4
    assert document.text == "\n\n".join(page.text for page in document.pages)
    assert [(page.start_offset, page.end_offset) for page in document.pages] == [
        (0, 4),
        (6, 6),
        (8, 9),
    ]
    # Re-encoding before slicing models JavaScript string offsets instead of Python code points.
    assert all(
        _utf16_slice(document.text, page.start_offset, page.end_offset) == page.text
        for page in document.pages
    )


def test_empty_document_is_rejected() -> None:
    """WHAT: Verifies that canonicalization rejects a multi-page document when normalization leaves
    no selectable text anywhere and exposes the stable PDF_NO_SELECTABLE_TEXT domain error.

    HOW:
    1. Supplies one empty page and one page containing only spaces plus CRLF.
    2. Calls build_canonical_document with a deterministic content hash.
    3. Captures DocumentProcessingError and requires its message to mention no selectable text.
    4. Verifies PDF_NO_SELECTABLE_TEXT so the HTTP layer can map the failure to status 422.
    """
    with pytest.raises(DocumentProcessingError, match="no selectable text") as captured:
        build_canonical_document(["", " \r\n "], "a" * 64)

    assert captured.value.code == "PDF_NO_SELECTABLE_TEXT"


def test_rejects_bytes_above_configured_limit_before_conversion() -> None:
    """WHAT: Verifies that DocumentProcessor enforces its byte limit before constructing a
    DocumentStream or asking the shared Docling converter to inspect the payload.

    HOW:
    1. Creates a processor whose maximum accepted payload is exactly three bytes.
    2. Calls extract with the four-byte payload b"four".
    3. Captures the immediate DocumentProcessingError raised by the size guard.
    4. Verifies PDF_TOO_LARGE, proving oversized bytes use the stable public error contract.
    """
    # The four-byte payload exceeds the configured boundary by exactly one byte.
    processor = DocumentProcessor(max_pdf_bytes=3)

    with pytest.raises(DocumentProcessingError) as captured:
        processor.extract(b"four")

    assert captured.value.code == "PDF_TOO_LARGE"


def _utf16_slice(value: str, start_offset: int, end_offset: int) -> str:
    """Slice a Python string using JavaScript-compatible UTF-16 code-unit offsets."""
    encoded = value.encode("utf-16-le")
    return encoded[start_offset * 2 : end_offset * 2].decode("utf-16-le")
