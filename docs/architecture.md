# Arquitectura

## Vista general

```mermaid
flowchart LR
  Web["React + Vite"] -->|"documents / materials / artifacts"| Server["Node + Effect server"]
  Client["Tutor HTTP client"] -->|"NDJSON"| TutorRoute["Tutor stream route"]
  Web -. "chat integration pending" .-> TutorRoute
  TutorRoute --> Tutor["TutorChatService"]
  Tutor --> Agent["AgentService"]
  Agent --> OpenRouterAdapter["OpenRouterAgentService"]
  OpenRouterAdapter --> OpenRouter["OpenRouter"]

  Server --> Materials["Materials / Poppler"]
  Server --> Artifacts["Artifacts filesystem"]
  Server --> PdfClient["PdfProcessorClient"]
  PdfClient --> PdfProcessor["FastAPI + Docling"]

  Materials --> Data["packages/server/.data"]
  Artifacts --> Data
```

El repositorio es un monorepo `pnpm`:

- `packages/shared`: contratos HTTP y schemas compartidos.
- `packages/server`: transporte, dominio y adaptadores de infraestructura.
- `packages/web`: interfaz React y estado cliente.
- `services/pdf-processor`: extracción canónica de PDFs con Python y Docling.

La web solo llama al backend TypeScript bajo `/api`. El procesador Python y OpenRouter permanecen detrás del servidor.

## Dirección de dependencias

```text
web --------> shared <-------- server
                               |
                               +--> infrastructure adapters
```

`shared` no depende de `server` ni de `web`. El dominio del servidor define servicios neutrales y la composición concreta vive en transporte/infraestructura.

## Contratos compartidos

Los contratos se definen en `packages/shared/src/api` y `packages/shared/src/schemas` con Effect Schema.

Flujo de cambios:

```text
shared schema
  -> server handler/service
  -> typed web client
```

Los mensajes del tutor son exclusivamente `user` y `assistant`. Los contratos de documentos conservan texto, páginas y offsets UTF-16 canónicos.

## Servidor

### Transporte

- `packages/server/src/index.ts`: lanza el runtime Node.
- `packages/server/src/transport/http/server.ts`: compone rutas, layers, OpenAPI y NDJSON.
- `packages/server/src/transport/http/handlers.ts`: implementa los endpoints compartidos.

### Dominio

- `domain/agents/agent-service.ts`: ejecución conversacional neutral del proveedor.
- `domain/agents/academic-tutor/tutor-chat-service.ts`: comportamiento del tutor.
- `domain/materials`: contratos de materiales y PDF.
- `domain/artifacts`: artifacts, attempts y grading.

### Infraestructura

- `infra/agents/openrouter-agent-service.ts`: OpenRouter, timeout, streaming y cancelación.
- `infra/materials`: filesystem y Poppler.
- `infra/artifacts`: persistencia JSON local.
- `infra/documents/pdf-processor-client.ts`: proxy validado al servicio Python.

## Tutor

```mermaid
sequenceDiagram
  participant User
  participant Web
  participant API as /api/tutor/chat/stream
  participant Tutor as TutorChatService
  participant Agent as AgentService
  participant OR as OpenRouter

  User->>Web: envía un mensaje
  Web->>API: historial + input
  API->>Tutor: streamMessage
  Tutor->>Agent: request neutral
  Agent->>OR: petición con timeout y AbortSignal
  OR-->>Agent: deltas de texto
  Agent-->>API: snapshots assistant acumulativos
  API-->>Web: eventos NDJSON + done
```

El cliente conserva el historial y lo envía en cada turno. El tutor actual no dispone de tools, persistencia de sesiones, búsqueda, RAG ni acceso directo a PDFs o artifacts.

## Extracción de documentos

```text
web
  -> POST /api/documents/extract
  -> TypeScript backend
  -> POST /v1/documents/extract
  -> pdf-processor
```

El servicio Python valida el PDF y genera el documento canónico. El backend valida esa respuesta y la web la renderiza sin recalcular offsets ni renormalizar texto.

## Web

La aplicación React usa el cliente tipado de `packages/shared` y Effect Atom para estado remoto. El workspace combina:

- proyectos y subida de PDF;
- una interfaz de chat con respuestas dummy, todavía no conectada al endpoint del tutor;
- lector de páginas canónicas y highlights;
- notas y artifacts almacenados por las APIs correspondientes.

## Persistencia local

El servidor usa `packages/server/.data` para materiales y artifacts. La carpeta está ignorada por Git y no es una base de datos compartida ni está diseñada para concurrencia fuerte.

## Trade-offs actuales

- El chat usa NDJSON manual mientras el resto de rutas usa Effect HTTP API.
- El backend del tutor está disponible, pero la UI de chat aún no lo consume.
- El tutor es deliberadamente conversacional y sin tools.
- La extracción de PDFs es síncrona y no tiene retries ni cola.
- La persistencia por filesystem prioriza simplicidad local.
- OpenRouter usa `openrouter/free` como default de desarrollo; producción debe fijar un modelo evaluado.
