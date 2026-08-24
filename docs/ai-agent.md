# AI agents

## Runtime actual

El backend ofrece dos comportamientos sobre el mismo contrato neutral `AgentService`:

- el tutor conversacional general, sin PDFs ni tools;
- el asistente PDF con `summarize`, `simplify`, `expand` y `chat`.

La web consume directamente el chat y las notas del asistente PDF mediante NDJSON. Conserva historial, notas y estados de generación dentro de cada proyecto en memoria; no persiste sesiones ni estado opaco del proveedor.

## Arquitectura

```text
Tutor HTTP routes                 PDF assistant routes
  -> TutorChatService               -> PdfAssistantService
                  \                 /
                    -> AgentService
                    -> OpenRouterAgentService
                    -> @openrouter/agent
                    -> OpenRouter
```

Archivos principales:

- `packages/server/src/domain/agents/agent-service.ts`: contrato neutral del proveedor y nombre neutral de tools aprobadas.
- `packages/server/src/domain/agents/academic-tutor/tutor-chat-service.ts`: instrucciones académicas del tutor general.
- `packages/server/src/domain/agents/pdf-assistant/`: contexto, routing de skills, prompts Eta y orquestación PDF.
- `packages/server/src/infra/agents/openrouter-agent-service.ts`: ejecución, server tools, streaming, errores y cancelación.
- `packages/server/src/infra/agents/openrouter-config.ts`: configuración con Effect.
- `packages/server/src/transport/http/pdf-assistant-routes.ts`: `/api/tasks` y `/api/chat` mediante NDJSON.

El dominio no importa tipos del SDK. La traducción de historial, `web-search` y la interoperabilidad Promise/Effect viven exclusivamente en infraestructura.

## Streaming

`AgentService.stream` emite primero el mensaje del usuario y después snapshots acumulativos del assistant. Las rutas PDF filtran el mensaje interno de usuario y exponen:

```json
{ "type": "output", "output": "For" }
{ "type": "output", "output": "For example..." }
{ "type": "done" }
```

Un fallo iniciado después de enviar las cabeceras se convierte en un evento `error`. La cancelación del navegador interrumpe el stream Effect, aborta el `AbortSignal` del SDK y ejecuta su limpieza.

El tutor conserva además `POST /api/tutor/chat` y `POST /api/tutor/chat/stream`. Su contrato de conversación continúa formado exclusivamente por mensajes `user` y `assistant`.

## Contexto PDF y skills

El backend carga el documento canónico por `contentHash` y calcula la selección con offsets UTF-16. Una selección dentro de una página recibe la anterior, actual y siguiente; una selección multipágina recibe las páginas atravesadas y la siguiente a la última.

Cada skill tiene su propia plantilla Eta:

- `summarize`: sin tools y con `floor(selectionWordCount / 2)` resuelto antes del prompt;
- `simplify`: sin tools y limitado al contexto local;
- `expand`: PDF completo y acceso opcional a web search;
- `chat`: PDF completo, historial neutral y acceso opcional a web search.

Los prompts delimitan el PDF como material no confiable. `expand` y `chat` indican al modelo que priorice el PDF, busque en la web solo cuando haga falta y diferencie ambas fuentes.

## Tools

La única tool implementada es el server tool `openrouter:web_search`. El dominio lo representa como `web-search`; el adapter lo traduce al tipo de OpenRouter.

Solo `expand` y `chat` reciben esa capacidad. `summarize`, `simplify` y el tutor general permanecen sin tools. No hay RAG, web fetch, PDF tools, tools de aplicación ni flujos HITL.

## Configuración

```env
OPENROUTER_API_KEY=...
OPENROUTER_MODEL=openrouter/free
OPENROUTER_TIMEOUT_MS=120000
```

- La API key se lee como valor redacted de Effect.
- El modelo es configurable sin tocar dominio o transporte.
- El timeout limita cada llamada y se combina con la cancelación del consumidor.

## Errores

Los fallos del SDK se convierten en `AgentExecutionError`. La causa original permanece en infraestructura. Los errores de repositorio, selección y prompt se convierten en respuestas públicas estables antes de abrir el stream.

No hay retries automáticos, persistencia de sesiones ni estado SDK en el cliente.

## Comprobaciones

```bash
pnpm --filter @proxus/server run test:openrouter-agent
pnpm --filter @proxus/server run test:pdf-assistant
pnpm --filter @proxus/server run typecheck
pnpm --filter @proxus/web run test:stream
pnpm --filter @proxus/web run build
```
