# PDF Knowledge Graph Implementation Instructions

These instructions govern deferred PDF graph generation across the TypeScript backend and the
private Python processor. They extend the repository-root and server instructions.

## Approved flow

```text
POST /api/documents/extract
  -> canonical document + opaque Docling analysis persisted
  -> process-local graph job enqueued
  -> canonical document returned immediately

background job
  -> private POST /v1/graphs/extract
  -> validated Proxus graph persisted under .data

Graph workspace
  -> GET /api/documents/:contentHash/knowledge-graph
  -> pending, running, ready, or failed
```

Do not retain uploaded PDF bytes. Do not make the browser call Python or OpenRouter directly.

## Ontology boundary

Node categories are fixed to:

```text
person
place
entity
concept
```

Document-specific relation types and simple node properties are dynamic. A generated relation must
have a stable uppercase predicate, a short display verb, an allowed source type, an allowed target
type, and a concrete description. Reject unknown endpoint types, reserved names, duplicates, and
generic relationships such as `RELATED_TO`.

Persist one application-owned graph schema containing its relation definitions, nodes, edges, and
page-level provenance. Do not expose NetworkX, Pydantic, Docling, or TemplateGen types publicly.

## Background execution

Use one process-local FIFO runner with bounded concurrency of one. It is intentionally ephemeral.
After a server restart, a missing graph returns to `pending` and the next status request may enqueue
it again. Do not add Redis, a distributed queue, persistent job records, automatic retries, or
worker services.

Enqueue automatically only after canonical document and Docling analysis persistence succeeds.
Deduplicate in-process work by `contentHash`. Keep current status and safe failure copy in memory. A
user retry may enqueue a failed job again.

## Persistence

Use separate file-backed repositories:

```text
.data/document-analysis/<contentHash>.json
.data/knowledge-graphs/<contentHash>.json
```

The graph repository exposes only the operations required by current generation and chat behavior.
Validate every persisted graph when reading. Missing or corrupt optional graph context must not make
ordinary PDF chat unavailable.

## Public API

The graph status endpoint is read-only:

```http
GET /api/documents/:contentHash/knowledge-graph
```

It returns a discriminated status. `ready` includes the graph; other states include only stable,
safe status information. A retry endpoint may transition only a failed or absent graph to pending.

```http
POST /api/documents/:contentHash/knowledge-graph/retry
```

Do not expose provider errors, prompts, source analysis, paths, or stack traces.

## Chat boundary

`PdfChatRequest.contextMode` explicitly selects `text` or `graph`. Only `graph` mode may load and
render a ready graph into the chat prompt. The graph remains secondary, cannot be cited, and must be
verified against canonical PDF text. It is not an AgentService tool.

## Tests

Use deterministic processor, repository, runner, and agent doubles. Verify enqueue-after-storage,
deduplication, status transitions, explicit retry, schema validation, and strict chat mode gating.
No automated test may call a live model.
