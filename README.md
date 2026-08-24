# Proxus Product Engineer Challenge

Aplicación fullstack inspirada en Proxus con tutor académico, asistente PDF streaming, workspace de lectura y artefactos de estudio.

El objetivo del repo no es ser una app cerrada, sino una base razonable para que una persona candidata pueda demostrar criterio de producto, arquitectura fullstack y uso pragmático de AI.

## Stack

- Monorepo con `pnpm` workspaces.
- Runtime backend: Node.js.
- Backend: TypeScript, Effect v4 beta, Effect HTTP API, OpenRouter.
- Frontend: React 19, Vite, Tailwind v4, `@effect/atom-react`.
- Contratos compartidos: `packages/shared`.
- Persistencia local simple: filesystem bajo `packages/server/.data` (`.data` está ignorado por git).
- Extracción de PDFs: microservicio Python con Docling bajo `services/pdf-processor`, accesible únicamente desde el backend TypeScript.
- Inspección y renderizado de PDFs locales: Poppler (`pdfinfo`, `pdftoppm`).

## Estructura

```txt
packages/
  shared/      # Schemas y contratos HTTP compartidos entre server y web
  server/      # Backend Node + Effect, tutor agent, materiales y artifacts
  web/         # App React + proxy /api hacia el backend

services/
  pdf-processor/  # Extracción canónica de PDFs con Python, FastAPI y Docling

docs/
  getting-started.md  # Cómo orientarse en la repo y añadir PDFs locales
  architecture.md     # Mapa de arquitectura actual
  development.md      # Setup, scripts y troubleshooting
  effect-primer.md    # Lectura rápida de Effect para este repo
  ai-agent.md         # Cómo funciona el tutor con AgentService y OpenRouter
  api.md              # Endpoints principales
  testing.md          # Checks y QA manual
  data.md             # Datos locales y storage
  resources.md        # Referencias externas sobre Effect, AI agents y evals
```

## Quickstart

Requisitos:

- Node.js 20+.
- pnpm instalado.
- CPython 3.12 y `uv`, o Docker, para ejecutar el procesador de PDFs.
- Poppler instalado (`pdfinfo` y `pdftoppm`) si quieres usar PDFs.
- Una API key de OpenRouter para probar el agente AI.

Instala dependencias:

```bash
pnpm install
```

Configura entorno:

```bash
cp .env.example .env
# edita OPENROUTER_API_KEY
```

Arranca el procesador en un terminal siguiendo su [`README`](./services/pdf-processor/README.md):

```bash
cd services/pdf-processor
uv sync --frozen
uv run docling-tools models download layout tableformer
uv run uvicorn proxus_document_processor.main:app --reload --env-file ../../.env
```

Arranca backend + frontend desde la raíz en otro terminal:

```bash
pnpm run dev
```

URLs por defecto:

- Web: <http://localhost:5173>
- API: <http://localhost:3000>
- Docs OpenAPI/Scalar: <http://localhost:3000/docs>
- OpenAPI JSON: <http://localhost:3000/openapi.json>
- Salud del procesador, solo para diagnóstico local: <http://127.0.0.1:8000/health>

## Comandos útiles

```bash
pnpm run typecheck
pnpm --filter @proxus/web run build
pnpm --filter @proxus/web run test:stream
pnpm --filter @proxus/web run test:knowledge-graph
pnpm --filter @proxus/server run test:openrouter-agent
pnpm --filter @proxus/server run test:pdf-assistant
pnpm --filter @proxus/server run test:pdf-processor
```

## Por dónde empezar si estás evaluando el proyecto

1. Lee [`docs/getting-started.md`](./docs/getting-started.md) para configurar el entorno y probar la aplicación.
2. Lee [`docs/architecture.md`](./docs/architecture.md) para ubicarte en paquetes y capas.
3. Si Effect no te resulta familiar, lee [`docs/effect-primer.md`](./docs/effect-primer.md) y [`docs/resources.md`](./docs/resources.md).
4. Ejecuta `pnpm run dev`, crea un proyecto y prueba el workspace PDF; usa [`docs/testing.md`](./docs/testing.md) para verificar el endpoint del tutor.
5. Si necesitas más detalle sobre storage local, sigue [`docs/data.md`](./docs/data.md); no subas `.data`.
6. Antes de entregar cambios, ejecuta [`docs/testing.md`](./docs/testing.md).

## Nota sobre runtime y package manager

El monorepo se instala y se orquesta con `pnpm`. El server corre en Node usando `tsx` para ejecutar TypeScript en desarrollo; la web corre con Vite.
