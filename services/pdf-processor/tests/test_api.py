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
    """WHAT: Verifies that the health endpoint responds without a PDF conversion.

    HOW:
    1. Sends a GET request to the health endpoint without a file upload.
    2. Verifies that the endpoint returns HTTP 200.
    3. Verifies that the response is the fixed healthy-status payload.
    """
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_extracts_normal_text_pdf(client: TestClient) -> None:
    """WHAT: Verifies successful canonical extraction from a one-page text PDF.

    HOW:
    1. Builds a minimal PDF containing selectable text.
    2. Uploads the fixture to the extraction endpoint as multipart form data.
    3. Verifies the successful status, page count, extracted text, source hash, and offset encoding.
    """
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
    """WHAT: Verifies that a PDF exceeding the page limit is rejected without truncation.

    HOW:
    1. Builds a textual PDF containing 21 pages.
    2. Uploads the complete fixture to the extraction endpoint.
    3. Verifies HTTP 422 and the PDF_PAGE_LIMIT_EXCEEDED error code.
    """
    response = client.post(
        "/v1/documents/extract",
        files={"file": ("long.pdf", make_text_pdf(["Page"] * 21), "application/pdf")},
    )

    assert response.status_code == 422
    assert response.json()["code"] == "PDF_PAGE_LIMIT_EXCEEDED"


def test_preserves_empty_page_when_document_has_text(client: TestClient) -> None:
    """WHAT: Verifies that an empty page is preserved when another page contains text.

    HOW:
    1. Builds a two-page PDF with one readable page and one empty page.
    2. Uploads the fixture and verifies that extraction succeeds.
    3. Verifies that both pages remain in the response.
    4. Verifies that the empty page has empty text and zero-width offsets.
    """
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
    """WHAT: Verifies that an image-only PDF is rejected while OCR remains disabled.

    HOW:
    1. Builds a minimal PDF containing an image but no selectable text.
    2. Uploads the fixture to the extraction endpoint.
    3. Verifies HTTP 422 and the PDF_NO_SELECTABLE_TEXT error code.
    """
    response = client.post(
        "/v1/documents/extract",
        files={"file": ("scan.pdf", make_image_only_pdf(), "application/pdf")},
    )

    assert response.status_code == 422
    assert response.json()["code"] == "PDF_NO_SELECTABLE_TEXT"


def test_rejects_non_pdf_bytes(client: TestClient) -> None:
    """WHAT: Verifies that non-PDF bytes are rejected despite PDF metadata.

    HOW:
    1. Creates an upload whose filename and media type claim it is a PDF.
    2. Sends plain non-PDF bytes to the extraction endpoint.
    3. Verifies HTTP 400 and the complete stable INVALID_PDF response.
    """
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
