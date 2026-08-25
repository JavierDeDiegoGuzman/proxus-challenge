"""Unit tests for deterministic structured canonical document construction."""

import pytest
from docling_core.types.doc import (
    BoundingBox,
    DocItemLabel,
    DoclingDocument,
    GroupLabel,
    ProvenanceItem,
    Size,
    TableCell,
    TableData,
)

from proxus_document_processor.document_service import (
    DocumentProcessingError,
    DocumentProcessor,
    build_canonical_document,
    normalize_text,
    utf16_length,
)


def test_normalization_is_conservative_and_deterministic() -> None:
    """WHAT: Verifies the exact conservative normalization contract for Unicode composition,
    non-breaking spaces, mixed line endings, trailing whitespace, outer whitespace, and code
    indentation.

    HOW:
    1. Builds one source containing decomposed "é", NBSP, CRLF, standalone CR, tabs, trailing
       spaces, and leading/trailing whitespace.
    2. Passes that source through normal text normalization and verifies the exact clean output.
    3. Normalizes an indented code fragment with leading-space preservation enabled.
    4. Verifies indentation remains while line-ending and trailing-space rules still apply.
    """
    source = "  Cafe\u0301\u00a0  \r\nSecond\t \rThird  \n"

    assert normalize_text(source) == "Café\nSecond\nThird"
    assert normalize_text("  x = 1  \r\n    y = 2  \n", preserve_leading_space=True) == (
        "  x = 1\n    y = 2"
    )


def test_structured_document_composes_with_utf16_offsets() -> None:
    """WHAT: Verifies that one Docling document becomes ordered application-owned blocks whose
    page, block, and table-cell ranges all address the sole UTF-16 canonical text.

    HOW:
    1. Builds a three-page Docling document containing an emoji title, repeated paragraph/list
       content, code, a formula, a spanning table cell, and an empty middle page.
    2. Converts it with the deterministic structured canonical builder and schema version 2.
    3. Verifies page order, the empty page, and exact document reconstruction from page slices.
    4. Verifies every approved block discriminator appears in reading order without copied text.
    5. Slices repeated leaf ranges to prove offsets came from appending, not text search.
    6. Verifies table headers, coordinates, and spans while merged content appears only once.
    7. Verifies the emoji title uses four UTF-16 units although Python counts three symbols.
    """
    document = build_canonical_document(_structured_docling_document(), 3, "a" * 64)

    assert document.schema_version == 2
    assert [page.page_number for page in document.pages] == [1, 2, 3]
    assert document.pages[1].blocks == []
    assert document.pages[1].start_offset == document.pages[1].end_offset
    assert document.text == "\n\n".join(
        _utf16_slice(document.text, page.start_offset, page.end_offset) for page in document.pages
    )

    assert [block.type for block in document.pages[0].blocks] == [
        "heading",
        "paragraph",
        "listItem",
    ]
    assert [block.type for block in document.pages[2].blocks] == [
        "heading",
        "code",
        "formula",
        "table",
    ]

    paragraph = document.pages[0].blocks[1]
    list_item = document.pages[0].blocks[2]
    assert _utf16_slice(document.text, paragraph.start_offset, paragraph.end_offset) == "Repeated"
    assert _utf16_slice(document.text, list_item.start_offset, list_item.end_offset) == "- Repeated"
    assert paragraph.start_offset != list_item.start_offset

    title = document.pages[0].blocks[0]
    assert _utf16_slice(document.text, title.start_offset, title.end_offset) == "A😀B"
    assert title.end_offset - title.start_offset == 4
    assert utf16_length("A😀B") == 4

    table = document.pages[2].blocks[-1]
    assert table.type == "table"
    assert [(cell.row, cell.column, cell.row_span, cell.column_span) for cell in table.cells] == [
        (0, 0, 1, 1),
        (0, 1, 1, 1),
        (1, 0, 1, 2),
    ]
    assert [cell.header for cell in table.cells] == [True, True, False]
    assert [
        _utf16_slice(document.text, cell.start_offset, cell.end_offset) for cell in table.cells
    ] == ["Name", "Value", "Merged"]
    assert _utf16_slice(document.text, table.start_offset, table.end_offset) == (
        "Name\tValue\nMerged\t"
    )


def test_empty_document_is_rejected() -> None:
    """WHAT: Verifies that structured canonicalization rejects a multi-page Docling document when
    no supported selectable blocks exist and exposes PDF_NO_SELECTABLE_TEXT.

    HOW:
    1. Creates a two-page Docling document containing no text, list, code, formula, or table items.
    2. Calls structured canonicalization with the exact source page count and deterministic hash.
    3. Captures the DocumentProcessingError and requires its message to mention no selectable text.
    4. Verifies the stable PDF_NO_SELECTABLE_TEXT code used by the HTTP boundary.
    """
    document = DoclingDocument(name="empty.pdf")
    document.add_page(page_no=1, size=Size(width=612, height=792))
    document.add_page(page_no=2, size=Size(width=612, height=792))

    with pytest.raises(DocumentProcessingError, match="no selectable text") as captured:
        build_canonical_document(document, 2, "a" * 64)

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
    processor = DocumentProcessor(max_pdf_bytes=3)

    with pytest.raises(DocumentProcessingError) as captured:
        processor.extract(b"four")

    assert captured.value.code == "PDF_TOO_LARGE"


def _structured_docling_document() -> DoclingDocument:
    """Build a compact three-page Docling fixture covering every approved block shape."""
    document = DoclingDocument(name="structured.pdf")
    for page_number in range(1, 4):
        document.add_page(page_no=page_number, size=Size(width=612, height=792))

    first_page = _provenance(1)
    document.add_title("A😀B", prov=first_page)
    document.add_text(DocItemLabel.PARAGRAPH, "Repeated", prov=first_page)
    list_group = document.add_group(label=GroupLabel.LIST, name="Example list")
    document.add_list_item("Repeated", marker="-", prov=first_page, parent=list_group)

    third_page = _provenance(3)
    document.add_heading("Details", level=2, prov=third_page)
    document.add_code("  x = 1\n    y = 2", prov=third_page)
    document.add_formula("E = mc²", prov=third_page)
    document.add_table(
        TableData(
            num_rows=2,
            num_cols=2,
            table_cells=[
                _table_cell("Name", 0, 0, column_header=True),
                _table_cell("Value", 0, 1, column_header=True),
                _table_cell("Merged", 1, 0, end_column=2),
            ],
        ),
        prov=third_page,
    )
    return document


def _provenance(page_number: int) -> ProvenanceItem:
    """Create deterministic page provenance for one synthetic Docling item."""
    return ProvenanceItem(
        page_no=page_number,
        bbox=BoundingBox(l=0, t=0, r=100, b=100),
        charspan=(0, 1),
    )


def _table_cell(
    text: str,
    row: int,
    column: int,
    *,
    end_column: int | None = None,
    column_header: bool = False,
) -> TableCell:
    """Create one table-cell origin with optional horizontal span metadata."""
    return TableCell(
        text=text,
        start_row_offset_idx=row,
        end_row_offset_idx=row + 1,
        start_col_offset_idx=column,
        end_col_offset_idx=end_column or column + 1,
        column_header=column_header,
    )


def _utf16_slice(value: str, start_offset: int, end_offset: int) -> str:
    """Slice a Python string using JavaScript-compatible UTF-16 code-unit offsets."""
    encoded = value.encode("utf-16-le")
    return encoded[start_offset * 2 : end_offset * 2].decode("utf-16-le")
