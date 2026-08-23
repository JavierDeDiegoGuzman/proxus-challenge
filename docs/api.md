# API

La API principal se define en `packages/shared/src/api/*` con Effect HTTP API.

En local:

- Docs interactivas: `http://localhost:3000/docs`
- OpenAPI JSON: `http://localhost:3000/openapi.json`

## Endpoints

### Tutor

```http
POST /api/tutor/chat
POST /api/tutor/chat/stream
```

`/stream` devuelve NDJSON:

```json
{ "type": "message", "message": {} }
{ "type": "done" }
```

La ruta streaming está implementada manualmente para soportar eventos incrementales.

### Materials

```http
GET /api/materials/
GET /api/materials/:id
```

Los materiales representan PDFs disponibles para el tutor. El server puede renderizar páginas vía Poppler para que el modelo configurado las procese como imágenes.

### Documents

```http
POST /api/documents/extract
Content-Type: multipart/form-data
```

Acepta exactamente un campo `file` de hasta 50 MiB. El backend delega la extracción al servicio Python privado y devuelve el documento canónico:

```json
{
  "schemaVersion": 1,
  "contentHash": "sha256",
  "pageCount": 1,
  "offsetEncoding": "utf-16",
  "pageSeparator": "\n\n",
  "text": "Canonical page text",
  "pages": [
    {
      "pageNumber": 1,
      "text": "Canonical page text",
      "startOffset": 0,
      "endOffset": 19
    }
  ]
}
```

Errores estables:

- `400 INVALID_PDF`
- `413 PDF_TOO_LARGE`
- `422 PDF_PAGE_LIMIT_EXCEEDED`
- `422 PDF_NO_SELECTABLE_TEXT`
- `422 PDF_PASSWORD_PROTECTED`
- `500 PDF_EXTRACTION_FAILED`
- `502 PDF_PROCESSOR_UNAVAILABLE`

### Artifacts

```http
GET /api/artifacts/
GET /api/artifacts/:id
POST /api/artifacts/:id/submit
```

`submit` crea y corrige un intento, devolviendo un attempt con estado `graded` cuando aplica.

## Tipos de artifact

- `note`: contenido markdown.
- `quiz`: preguntas cerradas.
- `test`: preguntas cerradas o `short-answer`.

Tipos de pregunta:

- `multiple-choice`
- `true-false`
- `short-answer` solo para tests.

Formato correcto para multiple choice:

```json
{
  "type": "multiple-choice",
  "options": [
    { "id": "a", "text": "Respuesta A" },
    { "id": "b", "text": "Respuesta B" }
  ]
}
```

El CLI tolera options como strings y las normaliza, pero el contrato estable usa `{ id, text }`.

## Cliente web

- Cliente API: `packages/web/src/api-client/client.ts`
- Runtime Effect: `packages/web/src/lib/runtime.ts`
- Acción de extracción: `packages/web/src/domain/documents/atoms.ts`
- Streaming tutor: `packages/web/src/domain/tutor/stream.ts`
