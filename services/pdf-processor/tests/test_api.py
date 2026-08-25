"""HTTP integration tests using the real shared Docling converter."""

import asyncio
import hashlib
from collections.abc import Iterator
from typing import Any
from unittest.mock import AsyncMock

import pytest
from docling_core.types.doc import DoclingDocument
from fastapi.testclient import TestClient

from proxus_document_processor.graph_service import GraphProcessingError
from proxus_document_processor.main import _run_graph_extraction, app, to_process
from proxus_document_processor.models import GraphExtractionRequest, KnowledgeGraph

from .pdf_factory import make_image_only_pdf, make_text_pdf


@pytest.fixture(scope="module")
def client() -> Iterator[TestClient]:
    """Run one application lifespan so all PDF requests reuse one converter."""
    with TestClient(app) as test_client:
        yield test_client


def test_health_does_not_convert_a_document(client: TestClient) -> None:
    """WHAT: Verifies that GET /health reports liveness through its fixed public contract without
    requiring a PDF upload or returning document-processing data.

    HOW:
    1. Uses the module-scoped TestClient whose application lifespan has initialized the processor.
    2. Sends GET /health with no multipart body or document input.
    3. Verifies that the endpoint returns HTTP 200.
    4. Verifies that the complete response is exactly {"status": "ok"} and contains no extraction
       fields.
    """
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_extracts_normal_text_pdf(client: TestClient) -> None:
    """WHAT: Verifies that POST /v1/documents/extract processes a real one-page selectable-text
    PDF and returns the required canonical metadata derived from its original bytes.

    HOW:
    1. Builds a deterministic PDF fixture containing the selectable text "Hello from Proxus".
    2. Uploads it as the sole multipart file to /v1/documents/extract with PDF metadata.
    3. Runs extraction through the real shared Docling converter initialized by the app lifespan.
    4. Verifies the private response separates the canonical document from its opaque analysis.
    5. Verifies schema version 2, one page, expected text, byte-derived hash, and UTF-16 offsets.
    6. Validates the analysis string back into a DoclingDocument without retaining the PDF bytes.
    """
    pdf_bytes = make_text_pdf(["Hello from Proxus"])

    response = client.post(
        "/v1/documents/extract",
        files={"file": ("lesson.pdf", pdf_bytes, "application/pdf")},
    )

    # The hash assertion proves identity comes from uploaded bytes, not normalized extracted text.
    assert response.status_code == 200
    body = response.json()
    document = body["document"]
    assert document["schemaVersion"] == 2
    assert document["pageCount"] == 1
    assert "Hello from Proxus" in document["text"]
    assert document["pages"][0]["blocks"][0]["type"] in {"heading", "paragraph"}
    assert "text" not in document["pages"][0]
    assert document["contentHash"] == hashlib.sha256(pdf_bytes).hexdigest()
    assert document["offsetEncoding"] == "utf-16"
    analysis = DoclingDocument.model_validate_json(body["analysisDocument"])
    assert analysis.name == "document"
    assert analysis.pages


def test_rejects_pdf_above_page_limit(client: TestClient) -> None:
    """WHAT: Verifies that a valid 21-page PDF is rejected as a whole when the configured maximum
    is 20 pages, rather than being silently truncated and returned as a successful document.

    HOW:
    1. Builds one valid textual PDF containing exactly 21 pages.
    2. Uploads the complete fixture to /v1/documents/extract as one multipart file.
    3. Lets the real converter enforce the application page limit.
    4. Verifies HTTP 422 instead of a successful shortened document.
    5. Verifies the stable PDF_PAGE_LIMIT_EXCEEDED error code used by the TypeScript backend.
    """
    # Twenty-one pages exercises rejection immediately above the configured twenty-page ceiling.
    response = client.post(
        "/v1/documents/extract",
        files={"file": ("long.pdf", make_text_pdf(["Page"] * 21), "application/pdf")},
    )

    assert response.status_code == 422
    assert response.json()["code"] == "PDF_PAGE_LIMIT_EXCEEDED"


def test_preserves_empty_page_when_document_has_text(client: TestClient) -> None:
    """WHAT: Verifies that canonical extraction accepts a mixed document with selectable text and
    preserves its empty second page with a valid zero-width UTF-16 offset range.

    HOW:
    1. Builds a two-page PDF whose first page says "Readable" and whose second page is empty.
    2. Uploads the complete fixture through /v1/documents/extract.
    3. Verifies HTTP 200 because at least one page contains selectable text.
    4. Verifies that both original pages remain in canonical page order.
    5. Verifies that page two has no blocks and equal start/end UTF-16 offsets.
    """
    response = client.post(
        "/v1/documents/extract",
        files={"file": ("mixed.pdf", make_text_pdf(["Readable", ""]), "application/pdf")},
    )

    assert response.status_code == 200
    # Equal offsets encode an empty page without removing its position from the document.
    pages = response.json()["document"]["pages"]
    assert len(pages) == 2
    assert pages[1]["blocks"] == []
    assert "text" not in pages[1]
    assert pages[1]["startOffset"] == pages[1]["endOffset"]


def test_rejects_image_only_pdf_without_ocr(client: TestClient) -> None:
    """WHAT: Verifies that a structurally valid image-only PDF is rejected as having no selectable
    text, proving the extraction flow does not silently enable OCR.

    HOW:
    1. Builds a valid one-page PDF containing a one-pixel image and no text objects.
    2. Uploads it as the sole multipart file to /v1/documents/extract.
    3. Runs it through the real Docling configuration with OCR disabled.
    4. Verifies HTTP 422 rather than an empty successful document.
    5. Verifies PDF_NO_SELECTABLE_TEXT, distinguishing this case from invalid PDF bytes.
    """
    response = client.post(
        "/v1/documents/extract",
        files={"file": ("scan.pdf", make_image_only_pdf(), "application/pdf")},
    )

    assert response.status_code == 422
    assert response.json()["code"] == "PDF_NO_SELECTABLE_TEXT"


def test_rejects_non_pdf_bytes(client: TestClient) -> None:
    """WHAT: Verifies that the processor validates uploaded bytes instead of trusting a .pdf
    filename or application/pdf media type, and returns the complete stable invalid-PDF contract.

    HOW:
    1. Creates an upload named "fake.pdf" with application/pdf metadata.
    2. Uses the literal payload "not a PDF" so the bytes cannot be recognized as a PDF document.
    3. Sends the misleading upload to /v1/documents/extract.
    4. Verifies HTTP 400 and the INVALID_PDF code.
    5. Verifies the exact public message and empty details object, excluding processor internals.
    """
    # Deliberately credible metadata proves neither filename nor media type is trusted as evidence.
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


def test_extracts_graph_through_private_json_contract(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """WHAT: Verifies that POST /v1/graphs/extract accepts the private stored-analysis envelope
    and serializes an application-owned knowledge graph without multipart PDF bytes.

    HOW:
    1. Replaces the lifespan graph processor with a deterministic double to prevent live model use.
    2. Sends a valid content hash and opaque analysis string as camelCase JSON fields.
    3. Verifies HTTP 200 and the graph schema/generation versions.
    4. Verifies the content hash crosses the endpoint unchanged and the empty graph uses the public
       camelCase contract.
    """
    monkeypatch.setattr(app.state, "graph_processor", _FakeGraphProcessor())

    response = client.post(
        "/v1/graphs/extract",
        json={"contentHash": "b" * 64, "analysisDocument": "opaque-analysis"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "schemaVersion": 1,
        "generationVersion": 1,
        "contentHash": "b" * 64,
        "relations": [],
        "nodes": [],
        "edges": [],
    }


def test_graph_endpoint_preserves_domain_error_across_worker_process(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """WHAT: Verifies a typed graph failure keeps its stable private HTTP contract after graph
    extraction moves across the cancelable worker-process boundary.

    HOW:
    1. Replaces the lifespan graph processor with a picklable double that raises
       GRAPH_TEMPLATE_FAILED inside the worker process.
    2. Sends a valid private graph-extraction request through FastAPI.
    3. Lets AnyIO serialize the exception back to the application process.
    4. Verifies the existing exception handler still returns HTTP 422 and the safe error payload.
    """
    monkeypatch.setattr(app.state, "graph_processor", _FailingGraphProcessor())

    response = client.post(
        "/v1/graphs/extract",
        json={"contentHash": "c" * 64, "analysisDocument": "opaque-analysis"},
    )

    assert response.status_code == 422
    assert response.json() == {
        "code": "GRAPH_TEMPLATE_FAILED",
        "message": "The document-specific graph schema could not be generated.",
        "details": {},
    }


def test_graph_extraction_cancels_worker_after_backend_disconnect(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """WHAT: Verifies disconnecting the private backend request cancels the isolated graph worker
    instead of leaving synchronous extraction running after the caller has timed out.

    HOW:
    1. Replaces AnyIO process execution with a deterministic coroutine that waits indefinitely.
    2. Supplies a request double that immediately reports its HTTP client as disconnected.
    3. Runs the graph-extraction coordinator and captures its cancellation.
    4. Verifies process execution requested hard cancellation and the waiting worker was canceled.
    """
    worker_cancelled = False

    async def run_until_cancelled(*_args: Any, **kwargs: Any) -> Any:
        """Stand in for one process call and record cancellation during its indefinite wait."""
        nonlocal worker_cancelled
        assert kwargs["cancellable"] is True
        try:
            await asyncio.Future()
        finally:
            worker_cancelled = True

    monkeypatch.setattr(to_process, "run_sync", run_until_cancelled)
    request = AsyncMock()
    request.is_disconnected.return_value = True

    with pytest.raises(asyncio.CancelledError):
        asyncio.run(
            _run_graph_extraction(
                request,
                _FakeGraphProcessor(),
                GraphExtractionRequest(
                    content_hash="d" * 64,
                    analysis_document="opaque-analysis",
                ),
            )
        )

    assert worker_cancelled is True


class _FakeGraphProcessor:
    """Return an empty graph for private HTTP contract testing."""

    def extract(self, request: Any) -> KnowledgeGraph:
        """Echo the validated request hash into a deterministic empty graph."""
        return KnowledgeGraph(content_hash=request.content_hash, relations=[], nodes=[], edges=[])


class _FailingGraphProcessor:
    """Raise one stable graph error inside private HTTP contract testing."""

    def extract(self, _request: Any) -> KnowledgeGraph:
        """Fail deterministically without invoking Docling Graph or a live model."""
        raise GraphProcessingError(
            "GRAPH_TEMPLATE_FAILED",
            "The document-specific graph schema could not be generated.",
        )
