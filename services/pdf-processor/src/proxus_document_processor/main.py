"""FastAPI entrypoint for canonical PDF and knowledge graph extraction."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated

from anyio import to_process
from fastapi import FastAPI, File, Request, UploadFile
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .document_service import MAX_PDF_BYTES, DocumentProcessingError, DocumentProcessor
from .graph_service import GraphProcessingError, GraphProcessor
from .models import (
    ApiError,
    DocumentExtractionResult,
    GraphExtractionRequest,
    HealthResponse,
    KnowledgeGraph,
)

ERROR_STATUS = {
    "INVALID_PDF": 400,
    "PDF_TOO_LARGE": 413,
    "PDF_PAGE_LIMIT_EXCEEDED": 422,
    "PDF_NO_SELECTABLE_TEXT": 422,
    "PDF_PASSWORD_PROTECTED": 422,
    "PDF_EXTRACTION_FAILED": 500,
}

GRAPH_ERROR_STATUS = {
    "GRAPH_TEMPLATE_FAILED": 422,
    "GRAPH_EXTRACTION_FAILED": 500,
}
GRAPH_DISCONNECT_POLL_SECONDS = 0.1


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Create and reuse stateless document and graph processors for the process lifetime."""
    app.state.document_processor = DocumentProcessor()
    app.state.graph_processor = GraphProcessor()
    yield


app = FastAPI(title="Proxus PDF Processor", version="1", lifespan=lifespan)


@app.exception_handler(DocumentProcessingError)
async def handle_document_error(
    _request: Request,
    error: DocumentProcessingError,
) -> JSONResponse:
    """Translate domain failures into the stable top-level HTTP error contract."""
    body = ApiError(code=error.code, message=error.message)
    return JSONResponse(
        status_code=ERROR_STATUS[error.code],
        content=body.model_dump(by_alias=True),
    )


@app.exception_handler(GraphProcessingError)
async def handle_graph_error(
    _request: Request,
    error: GraphProcessingError,
) -> JSONResponse:
    """Translate graph failures without exposing prompts, provider data, or stack traces."""
    body = ApiError(code=error.code, message=error.message)
    return JSONResponse(
        status_code=GRAPH_ERROR_STATUS[error.code],
        content=body.model_dump(by_alias=True),
    )


@app.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    """Report liveness without invoking Docling conversion."""
    return HealthResponse()


@app.post("/v1/documents/extract", response_model=DocumentExtractionResult)
async def extract_document(
    request: Request,
    file: Annotated[UploadFile, File(description="One PDF document")],
) -> DocumentExtractionResult:
    """Read one bounded upload and extract it outside the asynchronous event loop."""
    try:
        pdf_bytes = await file.read(MAX_PDF_BYTES + 1)
    finally:
        await file.close()

    processor: DocumentProcessor = request.app.state.document_processor
    return await run_in_threadpool(processor.extract, pdf_bytes)


@app.post("/v1/graphs/extract", response_model=KnowledgeGraph)
async def extract_graph(
    request: Request,
    extraction: GraphExtractionRequest,
) -> KnowledgeGraph:
    """Extract a graph in a process that can stop when the backend disconnects."""
    processor: GraphProcessor = request.app.state.graph_processor
    return await _run_graph_extraction(request, processor, extraction)


async def _wait_for_graph_disconnect(request: Request) -> None:
    """Wait until the private HTTP client disconnects from graph extraction."""
    while not await request.is_disconnected():
        await asyncio.sleep(GRAPH_DISCONNECT_POLL_SECONDS)


async def _run_graph_extraction(
    request: Request,
    processor: GraphProcessor,
    extraction: GraphExtractionRequest,
) -> KnowledgeGraph:
    """Run synchronous graph extraction behind a hard-cancelable process boundary."""
    worker_task = asyncio.create_task(
        to_process.run_sync(processor.extract, extraction, cancellable=True)
    )
    disconnect_task = asyncio.create_task(_wait_for_graph_disconnect(request))
    try:
        # Race completion against disconnect so AnyIO kills the worker instead of abandoning it.
        completed, _pending = await asyncio.wait(
            (worker_task, disconnect_task),
            return_when=asyncio.FIRST_COMPLETED,
        )
        if worker_task in completed:
            return await worker_task
        raise asyncio.CancelledError
    finally:
        worker_task.cancel()
        disconnect_task.cancel()
        await asyncio.gather(worker_task, disconnect_task, return_exceptions=True)
