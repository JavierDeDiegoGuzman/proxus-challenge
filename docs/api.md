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

En caso de fallo emite `{ "type": "error", "message": "..." }` en lugar de `done`. Un corte sin evento terminal también es un error para el cliente. `maxSteps` es opcional y solo admite enteros 1–8; el servidor aplica el mismo límite. Los eventos públicos de herramientas contienen metadatos de operación, sin JSON privado ni imágenes base64.

Los errores esperables tienen contratos 400 (`InvalidRequestError`), 404 (`NotFoundError`) o 503 (`OperationError`); los errores estructurales de payload se rechazan también con 400. GET del artefacto usa `PublicArtifact`, sin soluciones ni explicaciones privadas. Una entrega debe cubrir todas las preguntas exactamente una vez con IDs y opciones válidos. Solo su corrección devuelve las soluciones pertinentes.

### Materials

```http
GET /api/materials/
GET /api/materials/:id
```

Los materiales representan PDFs disponibles para el tutor. El server puede renderizar páginas vía Poppler para que Gemini las procese como imágenes.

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

### Topics

```http
GET /api/topics/
GET /api/topics/:id
POST /api/topics/prepare
```

`prepare` crea la estructura persistente de un tema a partir de un material PDF existente y páginas concretas. Todavía no genera actividades de aprendizaje.

```json
{
  "requestId": "uuid-generado-por-el-cliente",
  "title": "Tema 1: Introducción",
  "materialId": "material-demo",
  "pages": [1, 2, 3]
}
```

`requestId` hace idempotente la preparación: repetir exactamente la misma petición, incluso después de reiniciar el servidor, devuelve el mismo tema con `created: false`. Reutilizar el mismo identificador con otro título, material o páginas devuelve 400. Las páginas deben ser enteros positivos, únicos y estar dentro del PDF.

Cada tema expone `schemaVersion`, `revision`, fuentes y fechas UTC del servidor. El contenido persistido usa además un sobre interno `storageVersion: 1` para detectar formatos desconocidos en vez de interpretarlos silenciosamente.

## Cliente web

- Cliente API: `packages/web/src/api/client.ts`
- Runtime Effect: `packages/web/src/lib/runtime.ts`
- Streaming tutor: `packages/web/src/domain/tutor/stream.ts`
