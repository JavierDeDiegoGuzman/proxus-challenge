# Primeros pasos

Esta guía deja listo el monorepo, el procesador de PDFs, el tutor conversacional y el asistente PDF.

## 1. Ubícate en el repositorio

```text
packages/
  shared/      # Contratos HTTP y schemas
  server/      # API, dominio y adaptadores
  web/         # UI React + Vite

services/
  pdf-processor/  # Extracción PDF con FastAPI y Docling
```

Lectura recomendada:

1. [`development.md`](./development.md): entorno y scripts.
2. [`architecture.md`](./architecture.md): paquetes y dependencias.
3. [`ai-agent.md`](./ai-agent.md): runtime actual del tutor y del asistente PDF.
4. [`data.md`](./data.md): persistencia local.

## 2. Instala y configura

Requisitos:

- Node.js 20+ y pnpm.
- CPython 3.12 y `uv`, o Docker, para el procesador.
- Poppler (`pdfinfo` y `pdftoppm`) para materiales PDF locales.
- Una API key de OpenRouter para el chat.

Desde la raíz:

```bash
pnpm install
cp .env.example .env
```

Configura como mínimo:

```env
OPENROUTER_API_KEY=...
OPENROUTER_MODEL=openrouter/free
OPENROUTER_TIMEOUT_MS=120000
PDF_PROCESSOR_URL=http://127.0.0.1:8000
PDF_PROCESSOR_TIMEOUT_MS=120000
PDF_GRAPH_PROCESSOR_TIMEOUT_MS=600000
```

## 3. Arranca el procesador de PDFs

En un terminal:

```bash
cd services/pdf-processor
uv sync --frozen
uv run docling-tools models download layout tableformer
uv run uvicorn proxus_document_processor.main:app --reload --env-file ../../.env
```

Comprueba su salud:

```bash
curl http://127.0.0.1:8000/health
```

## 4. Arranca servidor y web

En otro terminal, desde la raíz:

```bash
pnpm run dev
```

URLs:

- Web: `http://localhost:5173`
- API: `http://localhost:3000`
- OpenAPI: `http://localhost:3000/docs`

## 5. Prueba el flujo

1. Crea un proyecto en la web.
2. Sube un PDF textual de hasta 20 páginas y 50 MiB.
3. Comprueba páginas, selección, highlights y notas.
4. Selecciona entre 15 y 100 palabras y comprueba que `Summarize`, `Expand` y `Simplify` actualizan una nota progresivamente.
5. Prueba el chat visual y comprueba que las respuestas aparecen progresivamente y permanecen separadas por proyecto.
6. Verifica el tutor general del backend directamente:

   ```bash
   curl --no-buffer \
     --header 'content-type: application/json' \
     --data '{"messages":[],"input":"Explain derivatives briefly."}' \
     http://localhost:3000/api/tutor/chat/stream
   ```

El tutor general responde con el historial enviado por el cliente y continúa sin tools ni acceso directo al PDF. El Chat visual usa el endpoint independiente `/api/chat`, que carga el documento canónico y puede buscar en la web cuando el PDF no es suficiente.

## 6. Datos locales opcionales

Los materiales, artifacts y documentos canónicos del backend viven bajo `packages/server/.data`, que está ignorado por Git. Consulta [`data.md`](./data.md) antes de añadir fixtures o limpiar contenido.

No subas PDFs privados, exámenes no autorizados, datos de estudiantes ni otros contenidos sensibles.

## 7. Ejecuta los checks

Sigue [`testing.md`](./testing.md) o ejecuta:

```bash
pnpm run typecheck
pnpm --filter @proxus/web run build
pnpm --filter @proxus/web run test:stream
pnpm --filter @proxus/server run test:openrouter-agent
pnpm --filter @proxus/server run test:pdf-assistant
pnpm --filter @proxus/server run test:pdf-processor
```

## Problemas frecuentes

### El chat falla

Verifica `.env`, la API key, el modelo y `OPENROUTER_TIMEOUT_MS`.

### La subida de PDF falla

Comprueba `http://127.0.0.1:8000/health`, `PDF_PROCESSOR_URL` y el timeout del procesador.

### El servidor no encuentra Poppler

Instala Poppler y confirma que `pdfinfo` y `pdftoppm` están disponibles en `PATH`.
