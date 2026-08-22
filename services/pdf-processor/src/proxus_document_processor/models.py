"""Typed HTTP contracts for canonical PDF extraction."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class ApiModel(BaseModel):
    """Serialize Python field names using the surrounding TypeScript camelCase convention."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class HealthResponse(ApiModel):
    """Report that the process is ready to receive requests."""

    status: Literal["ok"] = "ok"


class CanonicalPage(ApiModel):
    """Represent one PDF page with JavaScript-compatible document offsets."""

    page_number: int
    text: str
    start_offset: int
    end_offset: int


class CanonicalDocument(ApiModel):
    """Represent the stable, application-owned result of PDF extraction."""

    schema_version: Literal[1] = 1
    content_hash: str
    page_count: int
    offset_encoding: Literal["utf-16"] = "utf-16"
    page_separator: Literal["\n\n"] = "\n\n"
    text: str
    pages: list[CanonicalPage]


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
