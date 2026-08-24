# Proxus PDF Processor

Follow these steps to install, run, verify, and deploy the service.

1. Install CPython 3.12 and [`uv`](https://docs.astral.sh/uv/), then enter the service directory:

   ```bash
   cd services/pdf-processor
   ```

2. Install the locked dependencies and prefetch the layout and table models used by Docling:

   ```bash
   uv sync --frozen
   uv run docling-tools models download layout tableformer
   ```

3. Set the optional runtime limits and start the local development server with the root OpenRouter
   configuration used by Docling Graph:

   ```bash
   export MAX_PDF_PAGES=20
   export MAX_PDF_BYTES=52428800
   export OMP_NUM_THREADS=4
   uv run uvicorn proxus_document_processor.main:app --reload --env-file ../../.env
   ```

4. Verify health without invoking document conversion:

   ```bash
   curl http://127.0.0.1:8000/health
   ```

5. Extract one PDF through the synchronous multipart endpoint:

   ```bash
   curl --fail-with-body \
     --form 'file=@/absolute/path/to/document.pdf;type=application/pdf' \
     http://127.0.0.1:8000/v1/documents/extract
   ```

   The response contains one canonical text plus page-owned headings, paragraphs, list items,
   tables, code, and formulas whose ranges use inclusive/exclusive UTF-16 offsets. It also contains
   a SHA-256 hash of the uploaded bytes. PDFs over 20 pages or 50 MiB,
   invalid/password-protected PDFs, and documents without selectable text return stable
   machine-readable error codes. OCR is intentionally disabled.

6. Run the required checks:

   ```bash
   uv run ruff check .
   uv run pytest
   ```

7. Build the CPU-only deployment image with the required Docling models included:

   ```bash
   docker build -t proxus-pdf-processor .
   ```

8. Start the container with an explicit thread budget and private backend port:

   ```bash
   docker run --rm \
     --publish 127.0.0.1:8000:8000 \
     --env-file ../../.env \
     --env HOST=0.0.0.0 \
     --env PORT=8000 \
     --env MAX_PDF_PAGES=20 \
     --env MAX_PDF_BYTES=52428800 \
     --env OMP_NUM_THREADS=4 \
     proxus-pdf-processor
   ```

9. Place the container behind the TypeScript backend for production use; do not expose it
   directly to browsers.
