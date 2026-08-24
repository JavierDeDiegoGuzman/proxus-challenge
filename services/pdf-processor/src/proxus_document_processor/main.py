"""FastAPI entrypoint for synchronous canonical PDF extraction."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import FastAPI, File, Request, UploadFile
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .document_service import MAX_PDF_BYTES, DocumentProcessingError, DocumentProcessor
from .models import ApiError, DocumentExtractionResult, HealthResponse

ERROR_STATUS = {
    "INVALID_PDF": 400,
    "PDF_TOO_LARGE": 413,
    "PDF_PAGE_LIMIT_EXCEEDED": 422,
    "PDF_NO_SELECTABLE_TEXT": 422,
    "PDF_PASSWORD_PROTECTED": 422,
    "PDF_EXTRACTION_FAILED": 500,
}


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Create and reuse one document processor for the lifetime of the process."""
    app.state.document_processor = DocumentProcessor()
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
