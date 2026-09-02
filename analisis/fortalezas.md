# Fortalezas del Proyecto

## 1. Arquitectura limpia con separacion de capas

La separacion `transport -> domain <- infra` es clara y consistente. El dominio no importa implementaciones concretas, solo interfaces. Los handlers HTTP son delgados y delegan al dominio rapidamente.

**Evidencia**: `domain/materials/material.ts` define `MaterialRepository` como interfaz, implementada por `infra/materials/file-material-repository.ts` sin que el dominio lo sepa.

## 2. Contratos compartidos (shared)

Los schemas y contratos HTTP viven en `packages/shared`, evitando duplicacion entre server y web. Esto significa que:
- Los tipos de la API se generan una sola vez
- Si cambias un schema, `pnpm run typecheck` detecta el drift
- La web consume exactamente lo que el server produce

## 3. Agent harness custom bien disenado

El sistema de agente es sofisticado y no depende de frameworks pesados:
- **Skills como documentos** (no tools) que el modelo carga bajo demanda
- **CLI framework propio** con tokenizer, help system y error handling
- **Loop de ejecucion** con maxSteps para evitar loops infinitos
- **Solo 2 tools expuestas** al modelo: `load_skill` y `cli`
- Esto limita la superficie de ataque y hace el comportamiento del agente predecible

## 4. Effect AI como abstraccion

El uso de `LanguageModel` de Effect AI permite cambiar de proveedor sin tocar el dominio. El adapter de Gemini es una capa de infraestructura, no logica de negocio.

## 5. Sistema de evals

Hay un framework de evaluacion (`artifact-authoring.eval.ts`) que:
- Define datasets de casos de prueba con criterios de aceptacion
- Usa repositorios in-memory para aislamiento
- Verifica: artifact creado, mencion en output, ausencia de tool failures
- Es extensible a nuevos criterios

Esto demuestra madurez en el tratamiento de sistemas AI: no solo se construye, se evalua.

## 6. Streaming NDJSON nativo

El streaming del chat no depende de librerias externas. Usa `fetch` + `ReadableStream` + NDJSON. El decoder en `stream.ts` es limpio y maneja bien el buffering.

## 7. Normalizacion defensiva de input AI

`artifact-commands.ts` incluye normalizacion de preguntas multiple-choice: si el modelo genera opciones como strings en vez de objetos, las convierte automaticamente. Esto es pragmatico y reduce fragilidad.

## 8. Documentacion excelente

El proyecto tiene 9 documentos de referencia (`docs/`):
- Architecture, getting-started, development, effect-primer
- ai-agent, api, testing, data, resources

Esto es inusual para un MVP y facilita enormemente el onboarding.

## 9. CLI tool con help system

El mini-CLI framework es auto-descriptivo: cada comando soporta `--help`, tiene ejemplos y documentacion. Esto beneficia tanto al agente AI como a un humano que quiera probar via CLI.

## 10. Error handling tipado

Todos los errores del dominio son `Data.TaggedError` con tipos especificos:
- `ArtifactNotFound`, `AttemptNotFound`, `ArtifactTypeMismatch`
- `MaterialNotFound`, `InvalidPageRange`
- `CliError` con 7 variantes (tokenization, unknown command, missing argument, etc.)

## 11. Grading determinista y extensible

La correccion de quizzes es determinista (comparacion directa). El sistema soporta short-answer con scoring parcial. Es facilmente extensible a nuevos tipos de pregunta.

## 12. Monorepo bien organizado

pnpm workspaces con:
- Scripts consistentes entre paquetes
- TypeScript config separado por paquete
- Workspace protocol (`workspace:*`) para dependencias internas

## 13. Streamdown para markdown en tiempo real

El uso de `streamdown` permite renderizar markdown incrementalmente mientras el agente genera la respuesta. La experiencia es fluida.

## 14. Invalidation automatica

El sistema de invalidation (`domain/tutor/invalidation.ts`) detecta tool calls del agente y refresca automaticamente las queries de materiales y artifacts en el cliente.
