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

from .models import CanonicalDocument, CanonicalPage

MiB = 1024 * 1024
PAGE_SEPARATOR = "\n\n"
MAX_PDF_PAGES = int(os.getenv("MAX_PDF_PAGES", "20"))
MAX_PDF_BYTES = int(os.getenv("MAX_PDF_BYTES", str(50 * MiB)))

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


def normalize_page_text(value: str) -> str:
    """Normalize layout-neutral text differences without semantic rewriting."""
    normalized = unicodedata.normalize("NFC", value)
    normalized = normalized.replace("\r\n", "\n").replace("\r", "\n").replace("\u00a0", " ")
    return "\n".join(line.rstrip() for line in normalized.split("\n")).strip()


def utf16_length(value: str) -> int:
    """Return the number of UTF-16 code units used by JavaScript string indexing."""
    return len(value.encode("utf-16-le")) // 2


def build_canonical_document(page_texts: list[str], content_hash: str) -> CanonicalDocument:
    """Build the sole full-document representation from normalized per-page text."""
    pages: list[CanonicalPage] = []
    next_offset = 0

    for page_number, raw_text in enumerate(page_texts, start=1):
        text = normalize_page_text(raw_text)
        end_offset = next_offset + utf16_length(text)
        pages.append(
            CanonicalPage(
                page_number=page_number,
                text=text,
                start_offset=next_offset,
                end_offset=end_offset,
            )
        )
        # Public offsets include the separator because JavaScript indexes the composed text.
        next_offset = end_offset + utf16_length(PAGE_SEPARATOR)

    document_text = PAGE_SEPARATOR.join(page.text for page in pages)
    if not any(page.text for page in pages):
        raise DocumentProcessingError(
            "PDF_NO_SELECTABLE_TEXT",
            "The PDF contains no selectable text.",
        )

    return CanonicalDocument(
        content_hash=content_hash,
        page_count=len(pages),
        text=document_text,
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

    def extract(self, pdf_bytes: bytes) -> CanonicalDocument:
        """Validate and convert raw PDF bytes into the canonical public representation."""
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
        page_texts = [
            result.document.export_to_text(page_no=page_number)
            for page_number in range(1, result.input.page_count + 1)
        ]
        return build_canonical_document(
            page_texts,
            hashlib.sha256(pdf_bytes).hexdigest(),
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
