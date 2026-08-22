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
    """Normalize NFC, line endings, NBSP and trailing whitespace without semantic cleanup."""
    source = "  Cafe\u0301\u00a0  \r\nSecond\t \rThird  \n"

    assert normalize_page_text(source) == "Café\nSecond\nThird"


def test_canonical_pages_compose_with_utf16_offsets() -> None:
    """Prove canonical composition and offsets using an emoji and a preserved empty page."""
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
    """Reject a document only when every normalized page lacks selectable text."""
    with pytest.raises(DocumentProcessingError, match="no selectable text") as captured:
        build_canonical_document(["", " \r\n "], "a" * 64)

    assert captured.value.code == "PDF_NO_SELECTABLE_TEXT"


def test_rejects_bytes_above_configured_limit_before_conversion() -> None:
    """Enforce the byte limit before untrusted input reaches Docling."""
    processor = DocumentProcessor(max_pdf_bytes=3)

    with pytest.raises(DocumentProcessingError) as captured:
        processor.extract(b"four")

    assert captured.value.code == "PDF_TOO_LARGE"


def _utf16_slice(value: str, start_offset: int, end_offset: int) -> str:
    """Slice a Python string using JavaScript-compatible UTF-16 code-unit offsets."""
    encoded = value.encode("utf-16-le")
    return encoded[start_offset * 2 : end_offset * 2].decode("utf-16-le")
