"""Docling-backed conversion and deterministic canonical text construction."""

from __future__ import annotations

import hashlib
import os
import unicodedata
from io import BytesIO
from threading import Lock
from typing import Literal

from docling.datamodel.base_models import DocumentStream, InputFormat
from docling.datamodel.document import ConversionResult
from docling.datamodel.pipeline_options import PdfPipelineOptions
from docling.document_converter import ConversionStatus, DocumentConverter, PdfFormatOption
from docling_core.types.doc import (
    CodeItem,
    DoclingDocument,
    FormulaItem,
    ListGroup,
    ListItem,
    NodeItem,
    SectionHeaderItem,
    TableItem,
    TextItem,
    TitleItem,
)

from .models import (
    CanonicalBlock,
    CanonicalCodeBlock,
    CanonicalDocument,
    CanonicalFormulaBlock,
    CanonicalHeadingBlock,
    CanonicalListItemBlock,
    CanonicalPage,
    CanonicalParagraphBlock,
    CanonicalTableBlock,
    CanonicalTableCell,
    DocumentExtractionResult,
)

MiB = 1024 * 1024
PAGE_SEPARATOR = "\n\n"
MAX_PDF_PAGES = int(os.getenv("PDF_PROCESSOR_MAX_PAGES", "20"))
MAX_PDF_BYTES = int(os.getenv("PDF_PROCESSOR_MAX_BYTES", str(50 * MiB)))

ErrorCode = Literal[
    "INVALID_PDF",
    "PDF_TOO_LARGE",
    "PDF_PAGE_LIMIT_EXCEEDED",
    "PDF_NO_SELECTABLE_TEXT",
    "PDF_PASSWORD_PROTECTED",
    "PDF_EXTRACTION_FAILED",
]


class DocumentProcessingError(Exception):
    """Carry a stable public error while retaining an optional internal cause."""

    def __init__(self, code: ErrorCode, message: str) -> None:
        """Create a processing failure suitable for translation at the HTTP boundary."""
        super().__init__(message)
        self.code = code
        self.message = message


def create_document_converter() -> DocumentConverter:
    """Create the single PDF-only Docling converter used by an application process."""
    pipeline_options = PdfPipelineOptions(
        do_ocr=False,
        do_table_structure=True,
        enable_remote_services=False,
        allow_external_plugins=False,
    )
    return DocumentConverter(
        allowed_formats=[InputFormat.PDF],
        format_options={
            InputFormat.PDF: PdfFormatOption(pipeline_options=pipeline_options),
        },
    )


def normalize_text(value: str, *, preserve_leading_space: bool = False) -> str:
    """Normalize layout-neutral differences while optionally retaining code indentation."""
    normalized = unicodedata.normalize("NFC", value)
    normalized = normalized.replace("\r\n", "\n").replace("\r", "\n").replace("\u00a0", " ")
    normalized = "\n".join(line.rstrip() for line in normalized.split("\n"))
    return normalized.strip("\n") if preserve_leading_space else normalized.strip()


def utf16_length(value: str) -> int:
    """Return the number of UTF-16 code units used by JavaScript string indexing."""
    return len(value.encode("utf-16-le")) // 2


class _CanonicalTextBuilder:
    """Append canonical content while tracking JavaScript-compatible offsets."""

    def __init__(self) -> None:
        """Create an empty canonical text buffer."""
        self.parts: list[str] = []
        self.offset = 0

    def append(self, value: str) -> tuple[int, int]:
        """Append one exact value and return its inclusive/exclusive UTF-16 range."""
        start_offset = self.offset
        self.parts.append(value)
        self.offset += utf16_length(value)
        return start_offset, self.offset

    def build(self) -> str:
        """Join every appended value without further normalization."""
        return "".join(self.parts)


def _list_depth(item: ListItem, document: DoclingDocument) -> int:
    """Count nested Docling list groups without treating unrelated hierarchy as indentation."""
    group_count = 0
    parent_ref = item.parent
    while parent_ref is not None:
        parent = parent_ref.resolve(document)
        if isinstance(parent, ListGroup):
            group_count += 1
        parent_ref = parent.parent
    return max(0, group_count - 1)


def _has_table_parent(item: NodeItem, document: DoclingDocument) -> bool:
    """Detect rich table children whose text is already represented by their owning cell."""
    parent_ref = item.parent
    while parent_ref is not None:
        parent = parent_ref.resolve(document)
        if isinstance(parent, TableItem):
            return True
        parent_ref = parent.parent
    return False


def _block_separator(previous: CanonicalBlock | None, item: NodeItem) -> str:
    """Return the approved separator before one new canonical block."""
    if previous is None:
        return ""
    if isinstance(previous, CanonicalListItemBlock) and isinstance(item, ListItem):
        return "\n"
    return "\n\n"


def _append_table_block(
    builder: _CanonicalTextBuilder,
    item: TableItem,
    separator: str,
) -> CanonicalTableBlock | None:
    """Append one table once, preserving only origin cells and their spans."""
    normalized_cells = {
        (cell.start_row_offset_idx, cell.start_col_offset_idx): (cell, normalize_text(cell.text))
        for cell in item.data.table_cells
    }
    if (
        item.data.num_rows <= 0
        or item.data.num_cols <= 0
        or not any(text for _, text in normalized_cells.values())
    ):
        return None

    builder.append(separator)
    table_start = builder.offset
    cells: list[CanonicalTableCell] = []

    for row in range(item.data.num_rows):
        if row > 0:
            builder.append("\n")
        for column in range(item.data.num_cols):
            if column > 0:
                builder.append("\t")
            origin = normalized_cells.get((row, column))
            if origin is None:
                continue
            cell, text = origin
            start_offset, end_offset = builder.append(text)
            cells.append(
                CanonicalTableCell(
                    row=row,
                    column=column,
                    row_span=max(1, cell.end_row_offset_idx - cell.start_row_offset_idx),
                    column_span=max(1, cell.end_col_offset_idx - cell.start_col_offset_idx),
                    header=cell.column_header or cell.row_header or cell.row_section,
                    start_offset=start_offset,
                    end_offset=end_offset,
                )
            )

    return CanonicalTableBlock(
        start_offset=table_start,
        end_offset=builder.offset,
        row_count=item.data.num_rows,
        column_count=item.data.num_cols,
        cells=cells,
    )


def _append_block(
    builder: _CanonicalTextBuilder,
    item: NodeItem,
    document: DoclingDocument,
    previous: CanonicalBlock | None,
) -> CanonicalBlock | None:
    """Map one supported Docling item to an application block and canonical text range."""
    separator = _block_separator(previous, item)
    if isinstance(item, TableItem):
        return _append_table_block(builder, item, separator)
    if not isinstance(item, TextItem):
        return None

    text = normalize_text(item.text, preserve_leading_space=isinstance(item, CodeItem))
    if not text:
        return None

    marker = ""
    if isinstance(item, ListItem):
        marker = normalize_text(item.marker) or ("1." if item.enumerated else "-")
        text = f"{marker} {text}"

    builder.append(separator)
    start_offset, end_offset = builder.append(text)

    if isinstance(item, TitleItem):
        return CanonicalHeadingBlock(start_offset=start_offset, end_offset=end_offset, level=1)
    if isinstance(item, SectionHeaderItem):
        return CanonicalHeadingBlock(
            start_offset=start_offset,
            end_offset=end_offset,
            level=min(max(item.level, 1), 6),
        )
    if isinstance(item, ListItem):
        return CanonicalListItemBlock(
            start_offset=start_offset,
            end_offset=end_offset,
            depth=_list_depth(item, document),
            enumerated=item.enumerated,
            marker=marker,
        )
    if isinstance(item, CodeItem):
        language = item.code_language.value
        return CanonicalCodeBlock(
            start_offset=start_offset,
            end_offset=end_offset,
            language=None if language == "unknown" else language,
        )
    if isinstance(item, FormulaItem):
        return CanonicalFormulaBlock(start_offset=start_offset, end_offset=end_offset)
    return CanonicalParagraphBlock(start_offset=start_offset, end_offset=end_offset)


def build_canonical_document(
    document: DoclingDocument,
    page_count: int,
    content_hash: str,
) -> CanonicalDocument:
    """Build canonical text and structured ranges together from Docling reading order."""
    builder = _CanonicalTextBuilder()
    pages: list[CanonicalPage] = []
    seen_items: set[str] = set()

    for page_number in range(1, page_count + 1):
        page_start = builder.offset
        blocks: list[CanonicalBlock] = []
        for item, _level in document.iterate_items(page_no=page_number):
            if item.self_ref in seen_items:
                continue
            seen_items.add(item.self_ref)
            if _has_table_parent(item, document):
                continue

            block = _append_block(builder, item, document, blocks[-1] if blocks else None)
            if block is not None:
                blocks.append(block)

        pages.append(
            CanonicalPage(
                page_number=page_number,
                start_offset=page_start,
                end_offset=builder.offset,
                blocks=blocks,
            )
        )
        if page_number < page_count:
            # Page separators occupy canonical offsets but never belong to selectable blocks.
            builder.append(PAGE_SEPARATOR)

    if not any(page.blocks for page in pages):
        raise DocumentProcessingError(
            "PDF_NO_SELECTABLE_TEXT",
            "The PDF contains no selectable text.",
        )

    return CanonicalDocument(
        content_hash=content_hash,
        page_count=len(pages),
        text=builder.build(),
        pages=pages,
    )


class DocumentProcessor:
    """Convert bounded PDF bytes through one process-local, serialized Docling pipeline."""

    def __init__(
        self,
        converter: DocumentConverter | None = None,
        *,
        max_pdf_pages: int = MAX_PDF_PAGES,
        max_pdf_bytes: int = MAX_PDF_BYTES,
    ) -> None:
        """Configure the shared converter and enforced document limits."""
        self.converter = converter or create_document_converter()
        self.max_pdf_pages = max_pdf_pages
        self.max_pdf_bytes = max_pdf_bytes
        self._conversion_lock = Lock()

    def extract(self, pdf_bytes: bytes) -> DocumentExtractionResult:
        """Convert PDF bytes once and return canonical output plus its reusable Docling source."""
        if len(pdf_bytes) > self.max_pdf_bytes:
            raise DocumentProcessingError(
                "PDF_TOO_LARGE",
                f"The PDF exceeds the maximum size of {self.max_pdf_bytes} bytes.",
            )

        source = DocumentStream(name="document.pdf", stream=BytesIO(pdf_bytes))
        try:
            # ponytail: serialize one shared converter until Docling documents thread safety.
            with self._conversion_lock:
                result = self.converter.convert(
                    source,
                    raises_on_error=False,
                    max_num_pages=self.max_pdf_pages,
                    max_file_size=self.max_pdf_bytes,
                )
        except StopIteration as error:
            raise DocumentProcessingError(
                "INVALID_PDF", "The uploaded file is not a valid PDF."
            ) from error
        except Exception as error:
            # The narrow conversion boundary prevents Docling-specific failures reaching the API.
            raise DocumentProcessingError(
                "PDF_EXTRACTION_FAILED",
                "The PDF could not be extracted.",
            ) from error

        self._raise_for_failed_conversion(result)
        content_hash = hashlib.sha256(pdf_bytes).hexdigest()
        return DocumentExtractionResult(
            document=build_canonical_document(
                result.document,
                result.input.page_count,
                content_hash,
            ),
            # The private source preserves structure for graph extraction without retaining the PDF.
            analysis_document=result.document.model_dump_json(by_alias=True),
        )

    def _raise_for_failed_conversion(self, result: ConversionResult) -> None:
        """Translate failed Docling results into stable application error codes."""
        if result.status in {ConversionStatus.SUCCESS, ConversionStatus.PARTIAL_SUCCESS}:
            return

        if result.input.page_count > self.max_pdf_pages:
            raise DocumentProcessingError(
                "PDF_PAGE_LIMIT_EXCEEDED",
                f"The PDF exceeds the maximum of {self.max_pdf_pages} pages.",
            )

        error_text = " ".join(error.error_message for error in result.errors).lower()
        if "password" in error_text or "encrypted" in error_text:
            raise DocumentProcessingError(
                "PDF_PASSWORD_PROTECTED",
                "Password-protected PDFs are not supported.",
            )

        if not result.input.valid:
            raise DocumentProcessingError("INVALID_PDF", "The uploaded file is not a valid PDF.")

        raise DocumentProcessingError(
            "PDF_EXTRACTION_FAILED",
            "The PDF could not be extracted.",
        )
