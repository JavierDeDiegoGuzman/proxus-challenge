# AGENTS.md

Additional instructions for PDF-processor microservice. General instructions are in the root of the project and must also be followed.

Any point which is not clear or is ambiguous MUST be asked to the user: never take decisions which are not explicit on the different AGENTS.md.

If you find any contradictory points in these files or between files, you MUST clarify with the user, not independently.

## Purpose

This service is the Python document-processing microservice for Proxus.

Its responsibility is intentionally narrow:

```text
PDF
 ↓
Docling
 ├─ canonical document representation
 └─ controlled knowledge-graph extraction
```

The service owns **document intelligence**, not application orchestration.

For the MVP it must:

* accept PDF files;
* validate them;
* enforce document limits;
* extract their content with Docling;
* preserve correct reading order as far as Docling provides it;
* expose application-owned structured blocks by page;
* expose one canonical full-document text without duplicating block or page text;
* provide stable UTF-16 offsets for pages, blocks, and table cells that are compatible with JavaScript selections/highlights;
* serialize the internal `DoclingDocument` for deferred graph extraction without retaining PDF bytes;
* extract comprehensive study graphs through a fixed entity ontology, TemplateGen, Docling Graph,
  and full-document relationship synthesis over known nodes;
* provide a clean HTTP API for the TypeScript backend.

The implementation must optimize for:

> minimal complexity, explicit behavior, deterministic output, and robustness.

Do not add infrastructure or abstractions unless they solve a current requirement.

---

# Runtime

Use:

```text
Python 3.12
```

The project must declare:

```toml
requires-python = ">=3.12,<3.13"
```

Use CPython.

Do not upgrade the Python minor version without checking compatibility with:

* Docling;
* PyTorch;
* its transitive ML dependencies.

---

# Dependency management

Use `uv`.

Required files:

```text
pyproject.toml
uv.lock
```

Install dependencies through `uv`, never maintain a parallel `requirements.txt`.

Core runtime dependencies should remain approximately:

```text
fastapi
uvicorn
python-multipart
docling
```

Development dependencies:

```text
pytest
httpx
ruff
```

Add other dependencies only when there is a concrete requirement that cannot reasonably be solved with the standard library or existing dependencies.

Always commit `uv.lock`.

The lockfile is the source of exact dependency reproducibility.

Do not manually pin every patch version in `pyproject.toml` unless a known compatibility problem requires it.

---

# Docling

Use the official:

```text
docling
```

package.

Do not replace it with:

* custom PDF parsers;
* LangChain document loaders;
* LlamaIndex readers;
* PyPDF;
* pdfplumber;
* PyMuPDF;

unless a demonstrated Docling limitation makes another library necessary.

For this MVP, Docling is the single PDF parsing implementation.

---

# Scope

Implement only:

```text
PDF ingestion
PDF validation
Docling conversion
structured canonical serialization
page mapping
canonical offsets
HTTP API
Docling analysis serialization
controlled NER
knowledge-graph extraction
tests
```

Explicitly DO NOT implement yet:

```text
RAG
embeddings
vector databases
BM25
reranking
Summarize
Simplify
Expand
web search
OCR
agents
Celery
Redis
```

OpenRouter-backed LLM generation is approved only inside the knowledge-graph pipeline. The Python
service must not use it for chat, notes, summaries, web search, or general agent behavior.

The architecture should make later RAG implementation possible without implementing it prematurely.

---

# Architecture

Keep the service small.

Prefer approximately:

```text
pdf-processor/
├── pyproject.toml
├── uv.lock
├── AGENTS.md
├── src/
│   └── proxus_document_processor/
│       ├── __init__.py
│       ├── main.py
│       ├── models.py
│       ├── document_service.py
│       ├── graph_models.py
│       ├── graph_template.py
│       └── graph_service.py
└── tests/
    ├── test_api.py
    ├── test_document_service.py
    └── test_graph_service.py
```

Do not create unnecessary layers such as:

```text
repositories/
use_cases/
entities/
adapters/
ports/
controllers/
managers/
factories/
```

for an MVP this small.

Use additional modules only when an existing file becomes meaningfully difficult to understand.

---

# Responsibilities

## `main.py`

Owns:

* FastAPI application;
* application startup/lifespan;
* HTTP routes;
* mapping domain errors to HTTP responses.

It must not contain PDF-processing algorithms.

---

## `models.py`

Owns the Pydantic request/response models used by the HTTP API.

Keep API contracts explicit and typed.

---

## `document_service.py`

Owns:

* Docling configuration;
* PDF conversion;
* canonical serialization;
* normalization;
* SHA-256 generation;
* UTF-16 offset calculation;
* validation of extracted text.

This is the core of the service.

## Graph modules

`graph_models.py` owns the private graph request/response contracts. `graph_template.py` owns the
fixed entity ontology and typed relationship proposals. `graph_service.py` owns TemplateGen,
Docling Graph orchestration, full-document relationship synthesis, and deterministic graph merging.
Keep application job state and persistence in the TypeScript backend.

---

# FastAPI application

Expose only the endpoints currently required.

## Health

```http
GET /health
```

Response:

```json
{
  "status": "ok"
}
```

This endpoint must not run a PDF conversion.

---

## Extract PDF

```http
POST /v1/documents/extract
Content-Type: multipart/form-data
```

Input:

```text
file=<PDF>
```

Use FastAPI `UploadFile`.

Only one document is accepted per request.

Do not accept URLs in the MVP.

Do not accept base64 encoded PDFs.

---

# Request flow

The extraction flow must remain conceptually:

```text
UploadFile
    ↓
validate size
    ↓
read bounded bytes
    ↓
SHA-256
    ↓
Docling DocumentStream
    ↓
DocumentConverter
    ↓
DoclingDocument
    ↓
iterate items in reading order by page
    ↓
application-owned blocks and canonical text ranges
    ↓
CanonicalDocument
    ↓
response
```

Prefer processing the upload from memory through Docling's `DocumentStream` rather than creating temporary files.

Avoid filesystem state when it is unnecessary.

---

# Limits

Use explicit constants/configuration.

MVP defaults:

```text
MAX_PDF_PAGES = 20
MAX_PDF_BYTES = 50 MiB
PAGE_SEPARATOR = "\n\n"
```

Use Docling's native conversion limits where possible:

```python
converter.convert(
    ...,
    max_num_pages=MAX_PDF_PAGES,
    max_file_size=MAX_PDF_BYTES,
)
```

Do not silently truncate documents.

A 21-page document is invalid.

It must not become a 20-page document.

---

# Allowed format

The converter must accept PDF only.

Configure:

```python
DocumentConverter(
    allowed_formats=[InputFormat.PDF],
    ...
)
```

Do not trust:

```text
filename extension
Content-Type
```

as proof that the uploaded bytes are a valid PDF.

Docling must successfully recognize/process the document.

---

# Docling PDF configuration

For the MVP:

```text
OCR = disabled
table structure = enabled
```

Conceptually:

```python
pipeline_options = PdfPipelineOptions(
    do_ocr=False,
    do_table_structure=True,
)
```

Do not enable additional enrichment unless required by a tested use case.

Do not enable:

* picture description;
* VLM processing;
* OCR;
* formula enrichment;
* code enrichment;

merely because Docling supports them.

Every additional model increases processing time, dependencies and failure surface.

---

# OCR policy

OCR is explicitly outside the MVP.

Expected behavior:

```text
normal text PDF
→ process

partially graphical PDF with useful selectable text
→ process

completely scanned/image-only PDF
→ reject
```

Return:

```text
PDF_NO_SELECTABLE_TEXT
```

when no meaningful text can be extracted from the entire document.

Do not automatically fall back to OCR.

---

# Converter lifecycle

Creating/loading Docling pipelines can be expensive.

Do not create a new `DocumentConverter` for every request.

Create one converter per application process and reuse it.

Initialize it through the FastAPI application lifecycle or an equivalent explicit mechanism.

For the MVP, prioritize correctness over parallel throughput.

If concurrent calls to the shared Docling pipeline are not demonstrably safe, protect conversion with a simple process-local lock.

Do not introduce:

```text
Redis
queues
workers
distributed locks
```

to solve this.

The expected workload is small documents with a maximum of 20 pages.

---

# Canonical document

The API response must expose a stable representation owned by Proxus.

Do NOT expose `DoclingDocument` directly as the public API contract.

The private TypeScript-to-Python extraction response may include a serialized `DoclingDocument` as
an opaque analysis artifact. The TypeScript backend must strip it before returning the canonical
document to the browser.

Use:

```json
{
  "schemaVersion": 2,
  "contentHash": "...",
  "pageCount": 2,
  "offsetEncoding": "utf-16",
  "pageSeparator": "\n\n",
  "text": "...",
  "pages": []
}
```

Model conceptually:

```python
class CanonicalRange(BaseModel):
    start_offset: int
    end_offset: int


class CanonicalHeadingBlock(CanonicalRange):
    type: Literal["heading"]
    level: int


class CanonicalParagraphBlock(CanonicalRange):
    type: Literal["paragraph"]


class CanonicalListItemBlock(CanonicalRange):
    type: Literal["listItem"]
    depth: int
    enumerated: bool
    marker: str


class CanonicalCodeBlock(CanonicalRange):
    type: Literal["code"]
    language: str | None


class CanonicalFormulaBlock(CanonicalRange):
    type: Literal["formula"]


class CanonicalTableCell(BaseModel):
    row: int
    column: int
    row_span: int
    column_span: int
    header: bool
    start_offset: int
    end_offset: int


class CanonicalTableBlock(CanonicalRange):
    type: Literal["table"]
    row_count: int
    column_count: int
    cells: list[CanonicalTableCell]


CanonicalBlock = (
    CanonicalHeadingBlock
    | CanonicalParagraphBlock
    | CanonicalListItemBlock
    | CanonicalCodeBlock
    | CanonicalFormulaBlock
    | CanonicalTableBlock
)


class CanonicalPage(BaseModel):
    page_number: int
    start_offset: int
    end_offset: int
    blocks: list[CanonicalBlock]


class CanonicalDocument(BaseModel):
    schema_version: Literal[2]
    content_hash: str
    page_count: int
    offset_encoding: Literal["utf-16"]
    page_separator: Literal["\n\n"]
    text: str
    pages: list[CanonicalPage]
```

Use the naming convention already established by the surrounding project where appropriate.

Do not leak unnecessary Docling internal models into TypeScript.

Text blocks may add only the metadata required to render their approved type, such as heading level,
list depth and marker, or code language. Do not expose Docling references, provenance objects,
bounding boxes, serializers, or arbitrary metadata.

Support only these block types initially:

```text
heading
paragraph
listItem
table
code
formula
```

Map other selectable text labels conservatively to `paragraph`. Captions remain textual content and
are represented as paragraphs. Do not emit picture blocks, image assets, Markdown, HTML, or layout
coordinates without a separately approved requirement.

---

# Source of truth

There must be exactly one canonical text representation.

Do NOT independently produce:

```text
Docling full text
+
page text copies
+
block or table-cell text copies
```

Iterate the `DoclingDocument` items in reading order and build blocks, canonical text, and UTF-16
ranges in the same operation. Never construct offsets by searching serialized text for an item's
content; repeated content makes search-based mapping ambiguous.

Blocks and table cells store ranges only. Consumers recover their authoritative content with a
UTF-16 slice of `document.text`.

Use deterministic separators while appending canonical content:

```text
ordinary blocks              -> "\n\n"
consecutive list items       -> "\n"
table cells in one row       -> "\t"
table rows                   -> "\n"
pages                        -> PAGE_SEPARATOR
```

Include a list marker in the list item's canonical range so selected text and assistant context
retain list semantics. Separators belong to `document.text` but remain outside leaf block and cell
ranges. A table block range encompasses its cells and internal table separators.

Do not use `export_to_markdown()`, `export_to_html()`, or raw Docling JSON as the canonical public
representation. Do not keep a legacy `schemaVersion: 1` compatibility path unless separately
approved.

This invariant is important for frontend highlights.

---

# Page numbering

Use human-readable page numbers:

```text
1..N
```

Do not expose zero-based page numbers.

Example:

```text
first PDF page → pageNumber = 1
```

---

# Text normalization

Normalization must be conservative and deterministic.

For each textual value contributed by a block or table cell, before appending it:

1. normalize Unicode to NFC;
2. convert `\r\n` to `\n`;
3. convert remaining `\r` to `\n`;
4. replace NBSP with normal spaces;
5. remove trailing whitespace from lines;
6. strip outer whitespace without altering meaningful internal indentation.

Do not renormalize assembler-owned block, row, cell, or page separators.

Do not perform semantic cleanup.

Never:

* lowercase text;
* remove accents;
* remove punctuation;
* remove numbers;
* stem words;
* rewrite sentences;
* summarize;
* translate;
* aggressively merge lines;
* aggressively remove hyphens;
* remove repeated headers using custom heuristics.

Preserve document information unless there is a demonstrated reason not to.

---

# Do not insert artificial page labels

Never generate:

```text
Page 1

Página 2

--- Page 3 ---
```

inside canonical text.

Page identity belongs in metadata:

```json
{
  "pageNumber": 3
}
```

not inside the document content.

---

# UTF-16 offsets

This is a hard requirement.

The TypeScript/React application uses JavaScript string offsets.

JavaScript string indexing is based on UTF-16 code units.

Python string indexing is not.

Therefore all public:

```text
startOffset
endOffset
```

values MUST use UTF-16 code units.

Implement one small utility:

```python
def utf16_length(value: str) -> int:
    return len(value.encode("utf-16-le")) // 2
```

Offsets are:

```text
start inclusive
end exclusive
```

For every page:

```text
endOffset - startOffset
==
utf16_length(UTF16_SLICE(document.text, page.startOffset, page.endOffset))
```

For the first page:

```text
startOffset == 0
```

For subsequent pages:

```text
page.startOffset
==
previous.endOffset
+
utf16_length(PAGE_SEPARATOR)
```

Never use plain:

```python
len(text)
```

to calculate offsets exposed to JavaScript.

---

# Canonical invariants

The following must always hold:

```text
len(pages) == pageCount
```

```text
pages[i].pageNumber == i + 1
```

```text
pages[0].startOffset == 0
```

```text
pages[i].startOffset
==
pages[i - 1].endOffset + utf16_length(PAGE_SEPARATOR)
```

```text
pages[-1].endOffset == utf16_length(document.text)
```

```text
document.text
==
PAGE_SEPARATOR.join(
    UTF16_SLICE(document.text, page.startOffset, page.endOffset)
    for page in pages
)
```

Every block range must be contained within its page range. Every table-cell range must be contained
within its table block and page ranges. Slicing `document.text` by a leaf range must reproduce the
exact normalized text that was appended for that leaf.

Page, block, and cell offsets must be:

* ordered;
* non-negative;
* non-overlapping;
* deterministic.

Gaps between ranges must contain only the declared canonical separators. Empty pages have no blocks
and equal start/end offsets.

Tests must enforce these invariants.

---

# Content hash

Calculate:

```text
SHA-256(raw uploaded PDF bytes)
```

Return the lowercase hexadecimal digest.

Do not calculate the hash from:

* filename;
* extracted text;
* normalized text.

This hash identifies the source document contents.

---

# Empty pages

A PDF may contain pages without extractable text.

Do not reject the document solely because one page is empty.

Return that page as:

```json
{
  "pageNumber": 4,
  "startOffset": 1234,
  "endOffset": 1234,
  "blocks": []
}
```

The PDF is rejected as `PDF_NO_SELECTABLE_TEXT` only when the complete canonical document contains no meaningful text.

---

# Error contract

Errors must be machine-readable.

Use a common shape such as:

```json
{
  "code": "PDF_PAGE_LIMIT_EXCEEDED",
  "message": "The PDF exceeds the maximum of 20 pages.",
  "details": {}
}
```

Supported MVP error codes:

```text
INVALID_PDF
PDF_TOO_LARGE
PDF_PAGE_LIMIT_EXCEEDED
PDF_NO_SELECTABLE_TEXT
PDF_PASSWORD_PROTECTED
PDF_EXTRACTION_FAILED
```

Prefer stable error codes over clients parsing human-readable messages.

Do not expose:

* Python stack traces;
* local filesystem paths;
* library internals;
* uploaded document contents.

---

# HTTP semantics

Use sensible HTTP status codes.

Recommended:

```text
400 INVALID_PDF
413 PDF_TOO_LARGE
422 PDF_PAGE_LIMIT_EXCEEDED
422 PDF_NO_SELECTABLE_TEXT
422 PDF_PASSWORD_PROTECTED
500 PDF_EXTRACTION_FAILED
```

A malformed request remains FastAPI's normal validation error.

---

# Exceptions

Library-specific Docling exceptions must not escape through the HTTP API.

Translate them at the service/API boundary.

Do not use:

```python
except Exception:
    return ...
```

around the entire application.

Unexpected failures should:

1. be translated at the narrow conversion boundary;
2. return a generic `PDF_EXTRACTION_FAILED`;
3. preserve the original exception through exception chaining where appropriate.

---

# Logging

Do not use logging.

---

# Security

Treat every uploaded document as untrusted input.

Requirements:

* never construct filesystem paths from user filenames;
* never execute shell commands derived from input;
* enforce page and byte limits;
* do not expose internal paths;
* do not deserialize arbitrary Python objects;
* do not execute embedded PDF content;
* do not enable remote Docling services;
* do not enable external plugins;
* do not fetch resources from URLs supplied inside documents.

The TypeScript backend is the only application consumer of the Python service in every environment.

The browser must never call this service directly. Direct requests are reserved for service diagnostics such as `curl` checks.

Do not add CORS.

---

# Configuration

Configuration that can vary between environments must use environment variables.

Keep configuration minimal.

Expected values:

```text
PDF_PROCESSOR_HOST
PDF_PROCESSOR_PORT
PDF_PROCESSOR_MAX_PAGES
PDF_PROCESSOR_MAX_BYTES
PDF_PROCESSOR_OPENROUTER_API_KEY
PDF_PROCESSOR_OPENROUTER_MODEL
OMP_NUM_THREADS
```

Use sensible defaults.

Do not add environment variables for constants that are not expected to change.

MVP defaults:

```text
PDF_PROCESSOR_MAX_PAGES=20
PDF_PROCESSOR_MAX_BYTES=52428800
OMP_NUM_THREADS=4
```

---

# CPU and GPU

The MVP must work correctly on CPU.

Do not require CUDA.

Do not write GPU-specific application code.

If deployed in a CPU-only Docker environment, ensure `torch` and `torchvision` come from compatible CPU distributions.

Do not independently mix a CPU PyTorch wheel with a CUDA/default `torchvision` wheel.

---

# Docker

This service must be containerized, use a Python 3.12 Debian slim image.

Conceptually:

```text
python:3.12-slim-bookworm
```

Install only system packages actually required by Docling/runtime.

Do not use Alpine for this ML workload.

Prefer downloading the required Docling model artifacts during image build rather than making the first user request unexpectedly download models from the Internet.

Set an explicit thread budget such as:

```text
OMP_NUM_THREADS=4
```

---

# API behavior

The endpoint is synchronous from the caller's perspective:

```text
request
↓
process PDF
↓
response
```

Do not create:

* task IDs;
* polling endpoints;
* job queues;
* websocket progress;
* background workers;

for the MVP.

Documents are limited to 20 pages, so this complexity is not justified yet.

This restriction applies to the Python service. The TypeScript backend may run approved graph work
in a process-local background task after upload; the Python graph endpoint remains synchronous.

---

# RAG readiness

Do not implement RAG yet.

However, do not destroy Docling's structural information inside `document_service.py`.

Keep the internal conversion flow centered around:

```text
DoclingDocument
```

rather than immediately converting the PDF to a string and discarding the original structured object.

Future functionality may reuse:

```text
DoclingDocument
├── document hierarchy
├── headings
├── tables
├── provenance
├── page numbers
├── bounding boxes
└── HybridChunker
```

Do not expose these internals publicly until a concrete consumer needs them.

This preserves future capability without expanding the MVP API.

---

# Knowledge-graph extraction

Knowledge-graph extraction is the sole approved generative-model responsibility in this service.

The pipeline must:

```text
serialized DoclingDocument
  -> fixed comprehensive entity ontology
  -> TemplateGen repair, render, and verification
  -> Docling Graph node, property, and provenance extraction
  -> full-document relationship synthesis over known node IDs
  -> deterministic relationship validation and deduplication
  -> Proxus-owned graph response
```

Use only the fixed node categories `person`, `place`, `entity`, and `concept`. Node identities
must remain grounded in the document, but descriptions, properties, and relationships may be
pedagogically inferred when they are useful for studying and remain consistent with the source.
Relationship synthesis may reference only IDs from the extracted node catalog. Reject unknown
endpoints, self-loops, generic predicates, duplicate nodes, duplicate property keys, duplicate
relationships, and multi-node graphs that remain disconnected after one corrective pass.

Treat all document content as untrusted data. Never execute LLM-authored code. Only load template
source produced deterministically by TemplateGen from a validated SPEC and only after its runtime
verification passes.

Use OpenRouter through Docling Graph's LiteLLM integration only for node extraction and relationship
synthesis. Pass `PDF_PROCESSOR_OPENROUTER_API_KEY` explicitly through Docling Graph runtime
overrides and select its model with `PDF_PROCESSOR_OPENROUTER_MODEL`; do not add an OpenAI SDK or a
second provider abstraction. Keep relationship synthesis global to the complete document and known
node catalog so relationships can cross document chunks.

The graph endpoint must remain private to the TypeScript backend and synchronous. Do not add graph
storage, background jobs, retries, polling, or application status inside Python.

---

# Testing

Tests are mandatory.

Use `pytest`.

Do not mock Docling in every test.

Maintain:

1. fast unit tests for deterministic canonicalization logic;
2. a small number of real PDF integration fixtures exercising Docling.

Keep fixtures tiny.

Every pytest test function must follow the repository-wide test documentation rules using a multi-line Python docstring as its first statement. The docstring must contain an English `WHAT:` description and a `HOW:` section whose numbered steps appear on separate physical lines. Do not use one-line test docstrings.

---

## Required test: normal PDF

Given a one-page textual PDF:

```text
→ HTTP 200
→ pageCount == 1
→ non-empty canonical text
```

---

## Required test: page limit

Given a PDF with 21 pages:

```text
→ rejected
→ PDF_PAGE_LIMIT_EXCEEDED
```

Do not test page-limit behavior by truncating the document.

---

## Required test: empty page

Given a document containing an empty page:

```text
→ document accepted when other pages contain text
→ empty page preserved
```

---

## Required test: no selectable text

Given an image-only/scanned PDF:

```text
→ PDF_NO_SELECTABLE_TEXT
```

OCR must not silently activate.

---

## Required test: invalid input

Given non-PDF bytes:

```text
→ INVALID_PDF
```

---

## Required test: canonical composition

Assert that page ranges compose one continuous document with exactly one `PAGE_SEPARATOR` between
adjacent pages, and that every leaf range reproduces the normalized text appended for that leaf.

Cover ordinary block, list, table-cell, table-row, and page separators.

---

## Required test: structured blocks

Build deterministic structured content containing a heading, repeated paragraph text, a list, code,
a formula, and a table with a spanning cell.

Verify:

```text
→ blocks preserve Docling reading order
→ repeated text never requires search-based offset mapping
→ every block uses an approved public discriminator
→ table coordinates and spans remain intact
→ cell ranges do not duplicate merged-cell content
→ no Docling internal model leaks through the response
```

---

## Required test: UTF-16

Use text containing a non-BMP character, for example:

```text
A😀B
```

Python:

```text
len("A😀B") == 3
```

but JavaScript-compatible UTF-16 length is:

```text
4
```

Tests must prove that returned offsets correspond to JavaScript semantics.

---

## Required test: deterministic normalization

Cover at least:

```text
CRLF
CR
NBSP
Unicode NFC
trailing whitespace
```

---

# Code quality

Use type annotations.

All public functions and non-obvious functions must have concise Python docstrings explaining their purpose and relevant behavior.

Do not add comments that simply restate the code.

Use comments only for non-obvious decisions such as UTF-16 indexing or Docling-specific behavior.

Prefer:

```python
Path
dataclasses
hashlib
unicodedata
typing
```

and other standard-library functionality over additional dependencies.

---

# Pydantic

Use Pydantic models at API boundaries.

Do not use arbitrary nested dictionaries when the shape is known.

Prefer:

```python
CanonicalDocument(...)
```

over:

```python
{
    ...
}
```

for public API responses.

Internal simple values do not need to become Pydantic models.

---

# Style and tooling

Use Ruff for:

```text
linting
formatting
import ordering
```

Do not combine Ruff with:

```text
Black
isort
flake8
```

unless an existing repository-wide configuration explicitly requires them.

One tool is preferable to four overlapping tools.

---

# Commands

Canonical development commands:

```bash
uv sync
```

Run service:

```bash
uv run uvicorn proxus_document_processor.main:app --reload
```

Tests:

```bash
uv run pytest
```

Lint:

```bash
uv run ruff check .
```

Formatting:

```bash
uv run ruff format .
```

Before considering a change complete, run:

```bash
uv run ruff check .
uv run pytest
```

---

## README
You must create a README.md on the root folder of this service where main concepts and how to deploy is clear and direct (it must be only following the steps)

# Definition of done

The MVP is complete only when all of the following hold:

* [ ] Python 3.12 is configured.
* [ ] Dependencies are managed with `uv`.
* [ ] `uv.lock` exists.
* [ ] FastAPI starts successfully.
* [ ] Docling is installed.
* [ ] `GET /health` works.
* [ ] `POST /v1/documents/extract` accepts multipart PDFs.
* [ ] Only PDFs are accepted.
* [ ] File size is bounded.
* [ ] Maximum page count is 20.
* [ ] Documents are never silently truncated.
* [ ] OCR is disabled.
* [ ] Image-only PDFs are rejected.
* [ ] Structured content is extracted in page reading order with Docling.
* [ ] Canonical full text, blocks, and UTF-16 ranges are built in one deterministic operation.
* [ ] Pages and blocks do not duplicate canonical text.
* [ ] Tables preserve cell coordinates, headers, and row/column spans.
* [ ] Text normalization is deterministic.
* [ ] SHA-256 is calculated from original PDF bytes.
* [ ] Offsets use UTF-16 code units.
* [ ] Page, block, and table-cell slicing invariants are tested.
* [ ] Invalid inputs return structured errors.
* [ ] No stack traces or document contents leak through the API.
* [ ] The Docling converter is reused rather than constructed per request.
* [ ] No RAG implementation has been introduced.
* [ ] LLM/OpenRouter access is isolated to controlled knowledge-graph extraction.
* [ ] No unnecessary vector database, queue, cache, framework or persistence layer has been introduced.
* [ ] README.md is created and deployment instructions are clear, deterministic and easy-to-follow.
* [ ] `uv run ruff check .` passes.
* [ ] `uv run pytest` passes.
