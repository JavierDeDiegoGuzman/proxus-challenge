# Tutor AI agent

## Objetivo

El tutor del backend mantiene una conversación académica por turnos y expone respuestas incrementales por HTTP. Trabaja únicamente con los mensajes proporcionados por el cliente y no tiene tools ni acceso directo a materiales, artifacts o servicios internos.

El componente `Chat` de la web todavía usa respuestas dummy y no consume estos endpoints. La integración UI/backend es trabajo pendiente.

## Arquitectura

```text
HTTP tutor routes
  -> TutorChatService
  -> AgentService
  -> OpenRouterAgentService
  -> @openrouter/agent
  -> OpenRouter
```

Archivos principales:

- `packages/server/src/domain/agents/agent-service.ts`: contrato neutral del proveedor.
- `packages/server/src/domain/agents/academic-tutor/tutor-chat-service.ts`: instrucciones académicas y adaptación al contrato HTTP.
- `packages/server/src/infra/agents/openrouter-agent-service.ts`: ejecución, streaming, errores y cancelación.
- `packages/server/src/infra/agents/openrouter-config.ts`: configuración con Effect.
- `packages/server/src/transport/http/server.ts`: composición de layers y stream NDJSON.

El dominio no importa tipos del SDK de OpenRouter. La traducción de historial y la interoperabilidad Promise/Effect viven exclusivamente en infraestructura.

## Contrato de conversación

El cliente envía:

```json
{
  "messages": [
    { "role": "user", "content": "What is a derivative?" },
    { "role": "assistant", "content": "A derivative measures change." }
  ],
  "input": "Can you give me an example?"
}
```

Solo existen mensajes `user` y `assistant`. El cliente conserva el historial provider-neutral y lo vuelve a enviar en el siguiente turno.

La ruta `POST /api/tutor/chat/stream` devuelve NDJSON a los clientes que la consumen:

```json
{ "type": "message", "message": { "role": "user", "content": "Can you give me an example?" } }
{ "type": "message", "message": { "role": "assistant", "content": "For" } }
{ "type": "message", "message": { "role": "assistant", "content": "For example..." } }
{ "type": "done" }
```

Los mensajes assistant del stream son snapshots acumulativos, no deltas específicos del proveedor.

## Configuración

```env
OPENROUTER_API_KEY=...
OPENROUTER_MODEL=openrouter/free
OPENROUTER_TIMEOUT_MS=120000
```

- La API key se lee como valor redacted de Effect.
- El modelo es configurable sin tocar dominio o transporte.
- El timeout limita cada llamada y se combina con la cancelación del consumidor.

## Errores y cancelación

Los fallos del SDK se convierten en `AgentExecutionError`. La respuesta pública permanece genérica y la causa original no cruza el límite de infraestructura.

Al terminar, fallar o interrumpirse un stream, el adaptador aborta la petición y cancela el resultado del SDK. No hay retries automáticos.

## Comprobaciones

```bash
pnpm --filter @proxus/server run test:openrouter-agent
pnpm --filter @proxus/server run typecheck
```

La suite focalizada cubre configuración, ejecución básica, error tipado, streaming acumulativo y cancelación temprana.

## Alcance actual

No hay tools, RAG, acceso a PDFs, búsqueda web ni persistencia de sesiones. Esas capacidades requieren una fase aprobada y deben implementarse sobre `AgentService` y el runtime actual.
