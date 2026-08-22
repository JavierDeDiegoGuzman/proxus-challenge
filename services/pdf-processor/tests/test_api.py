"""HTTP integration tests using the real shared Docling converter."""

import hashlib
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from proxus_document_processor.main import app

from .pdf_factory import make_image_only_pdf, make_text_pdf


@pytest.fixture(scope="module")
def client() -> Iterator[TestClient]:
    """Run one application lifespan so all PDF requests reuse one converter."""
    with TestClient(app) as test_client:
        yield test_client


def test_health_does_not_convert_a_document(client: TestClient) -> None:
    """Return the fixed health response without requiring a PDF upload."""
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_extracts_normal_text_pdf(client: TestClient) -> None:
    """Convert a one-page textual PDF and return non-empty canonical text over HTTP."""
    pdf_bytes = make_text_pdf(["Hello from Proxus"])

    response = client.post(
        "/v1/documents/extract",
        files={"file": ("lesson.pdf", pdf_bytes, "application/pdf")},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["pageCount"] == 1
    assert "Hello from Proxus" in body["text"]
    assert body["contentHash"] == hashlib.sha256(pdf_bytes).hexdigest()
    assert body["offsetEncoding"] == "utf-16"


def test_rejects_pdf_above_page_limit(client: TestClient) -> None:
    """Reject all 21 pages instead of silently converting only the first 20."""
    response = client.post(
        "/v1/documents/extract",
        files={"file": ("long.pdf", make_text_pdf(["Page"] * 21), "application/pdf")},
    )

    assert response.status_code == 422
    assert response.json()["code"] == "PDF_PAGE_LIMIT_EXCEEDED"


def test_preserves_empty_page_when_document_has_text(client: TestClient) -> None:
    """Keep an empty page and its zero-width offsets when another page has selectable text."""
    response = client.post(
        "/v1/documents/extract",
        files={"file": ("mixed.pdf", make_text_pdf(["Readable", ""]), "application/pdf")},
    )

    assert response.status_code == 200
    pages = response.json()["pages"]
    assert len(pages) == 2
    assert pages[1]["text"] == ""
    assert pages[1]["startOffset"] == pages[1]["endOffset"]


def test_rejects_image_only_pdf_without_ocr(client: TestClient) -> None:
    """Return PDF_NO_SELECTABLE_TEXT for an image-only PDF, proving OCR stays disabled."""
    response = client.post(
        "/v1/documents/extract",
        files={"file": ("scan.pdf", make_image_only_pdf(), "application/pdf")},
    )

    assert response.status_code == 422
    assert response.json()["code"] == "PDF_NO_SELECTABLE_TEXT"


def test_rejects_non_pdf_bytes(client: TestClient) -> None:
    """Return the stable INVALID_PDF response even when metadata claims the input is a PDF."""
    response = client.post(
        "/v1/documents/extract",
        files={"file": ("fake.pdf", b"not a PDF", "application/pdf")},
    )

    assert response.status_code == 400
    assert response.json() == {
        "code": "INVALID_PDF",
        "message": "The uploaded file is not a valid PDF.",
        "details": {},
    }
