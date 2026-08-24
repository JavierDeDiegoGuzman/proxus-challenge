# Desarrollo local

## Requisitos

- Node.js 20+.
- pnpm.
- CPython 3.12 y `uv`, o Docker, para el procesador de PDFs.
- Poppler si vas a trabajar con PDFs:
  - macOS: `brew install poppler`
  - comandos esperados: `pdfinfo`, `pdftoppm`
- OpenRouter API key si vas a probar AI.

## Setup

```bash
pnpm install
cp .env.example .env
```

Edita `.env`:

```env
OPENROUTER_API_KEY=...
OPENROUTER_MODEL=openrouter/free
OPENROUTER_TIMEOUT_MS=120000
PORT=3000
PDF_PROCESSOR_URL=http://127.0.0.1:8000
PDF_PROCESSOR_TIMEOUT_MS=120000
PDF_GRAPH_PROCESSOR_TIMEOUT_MS=600000
WEB_PORT=5173
PROXUS_API_URL=http://localhost:3000
```

## Ejecutar el procesador de PDFs

En un terminal:

```bash
cd services/pdf-processor
uv sync --frozen
uv run docling-tools models download layout tableformer
uv run uvicorn proxus_document_processor.main:app --reload --env-file ../../.env
```

También puede ejecutarse con Docker siguiendo `services/pdf-processor/README.md`. No se expone a la web; el backend lo consume mediante `PDF_PROCESSOR_URL`.

## Ejecutar backend y web

```bash
pnpm run dev
```

Esto levanta:

- server en `http://localhost:3000`,
- web Vite en `http://localhost:5173`,
- proxy `/api/*` desde Vite hacia server.

El comando no arranca el procesador Python; mantenlo en ejecución en su propio terminal o contenedor.

## Ejecutar paquetes por separado

```bash
pnpm --filter @proxus/server run dev
pnpm --filter @proxus/web run dev
```

## Scripts útiles

```bash
pnpm run typecheck
pnpm --filter @proxus/web run build
pnpm --filter @proxus/web run test:stream
pnpm --filter @proxus/server run typecheck
pnpm --filter @proxus/server run test:openrouter-agent
pnpm --filter @proxus/server run test:pdf-assistant
pnpm --filter @proxus/server run test:pdf-processor
```

## Troubleshooting

### `pdfinfo` o `pdftoppm` no existe

Instala Poppler y reinicia el proceso del server.

### El server no arranca por configuración

El server valida dependencias críticas al arrancar:

- `OPENROUTER_API_KEY` debe existir.
- `pdfinfo` y `pdftoppm` deben estar disponibles en `PATH`.

Esto es intencional: preferimos fallar temprano antes que levantar una app que fallará al primer uso de AI/PDF.

### El chat falla al llamar al modelo

Comprueba:

- `.env` existe en la raíz,
- `OPENROUTER_API_KEY` es válida,
- `OPENROUTER_MODEL` apunta a un modelo disponible,
- la llamada termina antes de `OPENROUTER_TIMEOUT_MS`.

### La subida de PDF muestra que el procesador no está disponible

Comprueba:

- el servicio responde en `http://127.0.0.1:8000/health`,
- `PDF_PROCESSOR_URL` apunta a la dirección accesible desde el backend,
- la extracción termina antes de `PDF_PROCESSOR_TIMEOUT_MS`.

### El grafo del PDF no termina de generarse

Comprueba:

- el procesador Python se inició con la `.env` raíz y puede leer `OPENROUTER_API_KEY`,
- `OPENROUTER_MODEL` admite salida estructurada,
- la generación termina antes de `PDF_GRAPH_PROCESSOR_TIMEOUT_MS`.

### Cambié schemas y rompió todo

Es normal: `shared`, `server` y `web` están acoplados por contrato. Ejecuta `pnpm run typecheck` y arregla los errores desde `packages/shared` hacia fuera.
