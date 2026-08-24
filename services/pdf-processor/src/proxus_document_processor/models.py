"""Typed HTTP contracts for canonical structured PDF extraction."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class ApiModel(BaseModel):
    """Serialize Python field names using the surrounding TypeScript camelCase convention."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class HealthResponse(ApiModel):
    """Report that the process is ready to receive requests."""

    status: Literal["ok"] = "ok"


class CanonicalRange(ApiModel):
    """Locate one canonical structure inside the full UTF-16 document text."""

    start_offset: int
    end_offset: int


class CanonicalHeadingBlock(CanonicalRange):
    """Represent a bounded semantic heading."""

    type: Literal["heading"] = "heading"
    level: int


class CanonicalParagraphBlock(CanonicalRange):
    """Represent ordinary selectable document text."""

    type: Literal["paragraph"] = "paragraph"


class CanonicalListItemBlock(CanonicalRange):
    """Represent one list item including its canonical marker."""

    type: Literal["listItem"] = "listItem"
    depth: int
    enumerated: bool
    marker: str


class CanonicalCodeBlock(CanonicalRange):
    """Represent preformatted source code and its optional language."""

    type: Literal["code"] = "code"
    language: str | None = None


class CanonicalFormulaBlock(CanonicalRange):
    """Represent a textual mathematical formula."""

    type: Literal["formula"] = "formula"


class CanonicalTableCell(CanonicalRange):
    """Represent one table-cell origin without duplicating spanning content."""

    row: int
    column: int
    row_span: int
    column_span: int
    header: bool


class CanonicalTableBlock(CanonicalRange):
    """Represent a structured table with canonical cell ranges."""

    type: Literal["table"] = "table"
    row_count: int
    column_count: int
    cells: list[CanonicalTableCell]


CanonicalBlock = Annotated[
    CanonicalHeadingBlock
    | CanonicalParagraphBlock
    | CanonicalListItemBlock
    | CanonicalCodeBlock
    | CanonicalFormulaBlock
    | CanonicalTableBlock,
    Field(discriminator="type"),
]


class CanonicalPage(CanonicalRange):
    """Represent one PDF page and its application-owned structured blocks."""

    page_number: int
    blocks: list[CanonicalBlock]


class CanonicalDocument(ApiModel):
    """Represent the stable, application-owned result of PDF extraction."""

    schema_version: Literal[2] = 2
    content_hash: str
    page_count: int
    offset_encoding: Literal["utf-16"] = "utf-16"
    page_separator: Literal["\n\n"] = "\n\n"
    text: str
    pages: list[CanonicalPage]


class DocumentExtractionResult(ApiModel):
    """Carry the public document and opaque Docling source across the private backend boundary."""

    document: CanonicalDocument
    analysis_document: str


class ApiError(ApiModel):
    """Expose a machine-readable failure without leaking processor internals."""

    code: Literal[
        "INVALID_PDF",
        "PDF_TOO_LARGE",
        "PDF_PAGE_LIMIT_EXCEEDED",
        "PDF_NO_SELECTABLE_TEXT",
        "PDF_PASSWORD_PROTECTED",
        "PDF_EXTRACTION_FAILED",
    ]
    message: str
    details: dict[str, str | int] = Field(default_factory=dict)
