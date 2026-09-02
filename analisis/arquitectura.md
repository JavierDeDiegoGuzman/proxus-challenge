# Arquitectura — Analisis Detallado

## Vista general

El proyecto sigue una arquitectura en **tres capas** con direccion de dependencias clara:

```txt
transport -> domain <- infra
```

- **Transporte** llama al dominio (HTTP handlers, streaming NDJSON)
- **Dominio** define interfaces/puertos y reglas de negocio
- **Infraestructura** implementa los puertos del dominio

La composicion de capas se hace con `Layer` de Effect en `transport/http/server.ts`.

## Diagrama de capas

```txt
Browser (React + Vite + @effect/atom-react)
    |
    | HTTP / NDJSON
    v
Transport Layer
    ├── HTTP Handlers (handlers.ts)        — endpoints definidos en shared
    ├── TutorStreamRoute (/api/tutor/chat/stream) — streaming manual
    ├── OpenAPI docs (/docs)               — Scalar UI
    └── OpenAPI JSON (/openapi.json)
    |
    v
Domain Layer
    ├── TutorChatService                   — orquesta chat + agente
    ├── AgentHarness + AgentSession        — framework de agente
    ├── Materials Domain                   — puertos: MaterialRepository, PdfService
    └── Artifacts Domain                   — puerto: ArtifactRepository
    |
    v
Infrastructure Layer
    ├── GeminiModel (adapter)              — LanguageModel para Gemini
    ├── FileMaterialRepository             — filesystem
    ├── PopplerPdfService                  — CLI poppler
    ├── FileArtifactRepository             — filesystem JSON
    └── FileSessionRepository              — filesystem JSON
```

## Paquetes y dependencias

```txt
@proxus/web ──────► @proxus/shared ◄────── @proxus/server
                                              │
                                              ▼
                                         @proxus/ai-google
```

- `shared` NO depende de nadie (contratos puros)
- `server` depende de `shared` + `ai-google`
- `web` depende de `shared`
- `ai-google` es standalone (integracion Gemini + Effect AI)

## Flujo del agente tutor

```txt
Usuario escribe en Chat
    │
    ▼
POST /api/tutor/chat/stream  (NDJSON)
    │
    ▼
TutorChatService.streamMessage()
    │
    ├── crea AgentSession.make(harness)
    │
    ▼
AgentSession.execute()  — loop de hasta maxSteps iteraciones:
    │
    ├── renderiza prompt (system + historial)
    ├── LanguageModel.generateText()  →  Gemini API
    │
    ├── Si hay tool calls:
    │   ├── load_skill({name})  →  carga instrucciones
    │   └── cli({input})        →  ejecuta comando del dominio
    │       ├── materials list / materials view
    │       └── artifacts list/show/create/submit/attempts/grade
    │
    ├── Los tool results se anaden al contexto
    │
    └── Si no hay tool calls → respuesta final (assistant message)
    │
    ▼
NDJSON events: {type:"message", message} ... {type:"done"}
    │
    ▼
React: Streamdown renderiza markdown en tiempo real
```

## Sistema de CLI interno

El agente no llama directamente a funciones de dominio. Usa un mini-CLI framework custom (`packages/server/src/domain/agents/harness/cli.ts`) con:

- **Commands**: agrupables (`materials list`, `artifacts create`)
- **Arguments**: tipados (string, number, choice, optional)
- **Tokenizer**: soporta JSON entre comillas simples
- **Help system**: `--help` genera documentacion automatica
- **Error handling**: errores tipados con mensajes humanos

El modelo solo ve dos tools:
1. `load_skill({name})` — carga instrucciones de una skill
2. `cli({input})` — ejecuta un comando del dominio

## Skills

Las skills NO son tools directas. El modelo debe cargarlas explicitamente:

- `use-uploaded-materials`: workflow para listar y ver PDFs
- `create-study-artifacts`: workflow para crear notas, quizzes, tests

Esto limita la superficie de exposicion y fuerza al modelo a ser explicito sobre lo que va a hacer.

## Contratos HTTP (shared)

Definidos con Effect HTTP API en `packages/shared/src/api/`:

```txt
Api.ts            ProxusApi (composicion)
tutor.ts          TutorApi (chat, chat/stream)
materials.ts      MaterialsApi (list, get)
artifacts.ts      ArtifactsApi (list, get, submit)
```

Schemas en `packages/shared/src/schemas/`:

```txt
artifact.ts       Artifact, Attempt, Correction, SubmitInput
material.ts       PdfMaterial, PageImage, MaterialPageImages
agent-message.ts  UserMessage, AssistantMessage, ToolCallMessage, ToolResultMessage
```

## Modelo de datos

```txt
Artifact
  ├── note     { id, title, markdown }
  ├── quiz     { id, title, questions: (multiple-choice | true-false)[] }
  └── test     { id, title, questions: (multiple-choice | true-false | short-answer)[] }

Attempt
  ├── ungraded { id, artifactId, answers[], status: "ungraded" }
  └── graded   { ... + score, maxScore, summary, corrections[] }

Correction
  ├── multiple-choice  { correct, selectedOptionId, correctOptionId, explanation }
  ├── true-false       { correct, answer, correctAnswer, explanation }
  └── short-answer     { score, maxScore, feedback }
```

## Grading

La correccion es **determinista para auto-gradables**:
- Multiple-choice: comparacion directa de `selectedOptionId` vs `correctOptionId`
- True-false: comparacion booleana
- Short-answer: comparacion normalizada (trim + lowercase) con `expectedAnswer`

## Persistencia

Todo por filesystem JSON bajo `.data/`. Sin concurrencia, sin transacciones, sin indices. Simple pero fragil.

## Composicion de layers (server.ts)

```typescript
HttpServerLive = Routes
  .provide(DomainLive)    // TutorChatServiceLive + GeminiModel
  .provide(InfraLive)     // FileMaterialRepository + PopplerPdfService + FileArtifactRepository
  .provide(NodeHttpServer.layer)
```

## Decisiones arquitectonicas notables

1. **Sin base de datos**: filesystem JSON deliberado para simplificar el challenge
2. **Sin autenticacion**: scope educativo, no productivo
3. **Streaming manual**: NDJSON sobre fetch nativo, no SSE ni WebSocket
4. **Agent harness custom**: no usa frameworks como LangChain o Vercel AI SDK
5. **CLI como interfaz del modelo**: el agente habla con el dominio via comandos de texto
6. **Skills como documentos**: no como tools, carga bajo demanda
