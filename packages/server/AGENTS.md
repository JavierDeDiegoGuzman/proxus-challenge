# TypeScript Backend Instructions

These instructions apply to `packages/server` and extend the repository-root `AGENTS.md`.

## Responsibility

- The TypeScript backend is the browser-facing application boundary and owns orchestration between the web application and internal services.
- Browser requests must use the public `/api` routes. Never expose internal service URLs or require browser CORS for them.
- Keep product and orchestration behavior in TypeScript; keep PDF document intelligence inside `services/pdf-processor`.

## Feature-specific instructions

Some server subsystems have additional implementation rules under `src/instructions/`. These files extend the repository-root and server instructions; they do not replace them.

Before modifying a listed subsystem, read and follow its referenced instruction file. Keep detailed feature rules in the corresponding file instead of duplicating them in this `AGENTS.md`.

- **AI agents / OpenRouter:** read `src/instructions/openrouter-agent.md` before changing agent runtime code, LLM/model integration, OpenRouter configuration, agent streaming, agent execution, or dependencies used by the agent stack. This includes changes under `src/domain/agents`, `src/infra/agents`, and any application/transport code that directly composes the agent runtime.
- **PDF assistant tasks and chat:** read `src/instructions/pdf-assistant.md` before changing `/api/tasks`, `/api/chat`, canonical-document persistence, PDF selection or context contracts, task or chat skills, prompt templates, web-search behavior, or retrieval-related code.
- **PDF knowledge graphs:** read `src/instructions/pdf-knowledge-graph.md` before changing graph-source persistence, graph jobs, graph endpoints, graph schemas, or Docling Graph orchestration.

## Implementation policy

- Prefer the smallest direct implementation that satisfies a current requirement.
- Reuse existing Effect services, layers, HTTP API contracts, and platform capabilities before adding code or dependencies.
- Do not introduce repositories, use-case classes, factories, or interfaces solely to wrap one straight HTTP call.
- Add a service boundary when it provides concrete composition or test value; keep its contract and sole implementation together when another layer would add no clarity.
- Do not add retries, queues, caches, persistence, background jobs, or circuit breakers without an approved requirement. Canonical-document persistence and the process-local PDF graph job are the only approved additions defined in the feature instructions.

## Persistence

- Treat `packages/server/.data` as the backend's local file-backed development database. Never commit its runtime contents.
- Define small, provider-neutral repository contracts in the domain around current application use cases.
- Keep file-backed repository implementations in infrastructure and compose them through Effect Layers.
- Application and domain code must depend on repository contracts, not on paths, JSON serialization, filesystem services, or storage-specific errors.
- Validate serialized data against the canonical application schema when reading it and map persistence failures to explicit typed errors.
- Keep each repository limited to operations required by current behavior. Do not introduce a generic CRUD repository, ORM abstraction, query language, or speculative transaction API.
- Preserve the ability to replace a file-backed adapter with PostgreSQL without changing HTTP contracts, domain behavior, or application orchestration. Storage layouts and database-specific concerns remain inside the infrastructure adapter.

## HTTP contracts

- Define every browser-facing API contract and schema in `packages/shared`.
- Implement shared endpoints with Effect HTTP API handlers.
- Streaming endpoints may use a manual `HttpRouter` route when `HttpApiBuilder` cannot represent an incremental response. Keep their request, event, and error schemas in `packages/shared` and use NDJSON consistently.
- Validate responses from internal services before returning them to clients.
- Do not expose Python, FastAPI, or Docling implementation types through the public API.

## PDF extraction flow

The supported extraction flow is:

```text
web
  -> POST /api/documents/extract
  -> TypeScript backend
  -> POST /v1/documents/extract
  -> pdf-processor
```

- Accept `multipart/form-data` with exactly one `file` part.
- Enforce a 50 MiB file limit at the public HTTP boundary; the Python processor remains authoritative for PDF validity and page limits.
- Do not trust the filename or browser-supplied media type as proof that the bytes are a PDF.
- Effect may persist the bounded multipart upload in a scoped temporary file. Read it through `FileSystem` and do not create a permanent copy of the uploaded PDF bytes.
- Forward the original bytes, filename, and media type with native `fetch`, `FormData`, and `Blob`.
- Return the validated canonical document without renormalizing text, rebuilding pages or blocks, adding page labels, recalculating offsets, or discarding table-cell structure.
- Save the validated canonical response through `CanonicalDocumentRepository` before returning it. Persist the canonical document and approved Docling analysis artifact, but never persist the uploaded PDF bytes.
- Persist the processor's serialized Docling analysis separately for deferred graph generation and never expose it through the browser-facing response.
- After both document artifacts are stored, enqueue graph generation in the approved process-local runner without delaying the extraction response.
- Preserve canonical text, page ranges, structured blocks, table cells, and every processor-owned UTF-16 offset exactly across validation, persistence, and the browser response.
- Derive authoritative page or selection text with UTF-16 slices of `document.text`; do not recreate removed per-page or per-block text copies in TypeScript.
- Keep structured blocks presentation-neutral and do not interpret or translate Docling item types in the backend. The processor owns the application-facing block mapping, while the web application owns rendering.

## Processor client

- Keep the processor adapter under `src/infra/documents`.
- Use one small Effect service for composition and deterministic tests; do not create a parallel domain repository for the synchronous proxy.
- Configure the base URL with `TYPESCRIPT_BACKEND_PDF_PROCESSOR_URL`, defaulting to `http://127.0.0.1:8000`.
- Configure extraction with `TYPESCRIPT_BACKEND_PDF_EXTRACTION_TIMEOUT_MS`, defaulting to `120000`.
- Configure graph extraction with `TYPESCRIPT_BACKEND_PDF_GRAPH_TIMEOUT_MS`, defaulting to `600000`.
- Do not retry extraction automatically.

## Error semantics

- Preserve validated processor errors and their HTTP semantics:
  - `400 INVALID_PDF`
  - `413 PDF_TOO_LARGE`
  - `422 PDF_PAGE_LIMIT_EXCEEDED`
  - `422 PDF_NO_SELECTABLE_TEXT`
  - `422 PDF_PASSWORD_PROTECTED`
  - `500 PDF_EXTRACTION_FAILED`
- Convert network failures, timeouts, invalid JSON, and responses that violate the processor contract into `502 PDF_PROCESSOR_UNAVAILABLE`.
- Return `503 PDF_DOCUMENT_STORAGE_UNAVAILABLE` when extraction succeeds but the canonical document cannot be saved.
- Keep the unavailable message generic. Do not expose URLs, response bodies, stack traces, paths, or processor internals.

## Tests and completion

- Use Node's built-in `node:test` runner and the existing `tsx` runtime for focused backend tests; do not add a test framework for this integration.
- Test a canonical success, a structured processor rejection, and an unavailable or malformed response.
- Before completing backend changes, run:

```bash
pnpm --filter @proxus/server run test:pdf-processor
pnpm --filter @proxus/server run test:pdf-assistant
pnpm --filter @proxus/server run typecheck
```

- Audit every changed named function against the root documentation requirements.
