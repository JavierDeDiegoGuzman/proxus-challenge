# Debilidades y Areas de Mejora

## 1. Schemas duplicados entre shared y domain

**Problema**: Los schemas de `Artifact`, `QuizQuestion`, `TestQuestion`, `ArtifactAttempt`, etc. estan definidos DOS veces:
- `packages/shared/src/schemas/artifact.ts`
- `packages/server/src/domain/artifacts/artifact.ts`

Son copias casi identicas. Si cambias una, la otra no se actualiza automaticamente. Esto viola DRY y crea riesgo de drift.

**Impacto**: Alto. Un cambio en el schema de preguntas romperia ambos lados silenciosamente.

## 2. `gemini.ts` esta en domain en vez de infra

**Problema**: `packages/server/src/domain/agents/gemini.ts` es un adapter de infraestructura (conecta con Google Gemini API), pero vive en `domain/agents/`. La propia documentacion lo reconoce:

> "gemini.ts esta bajo domain/agents por cercania al agente, pero conceptualmente actua como adapter de infraestructura para LanguageModel."

**Impacto**: Medio. Rompe la regla `transport -> domain <- infra`.

## 3. Sin tests unitarios tradicionales

**Problema**: Solo hay un eval de artifact authoring que requiere API key de Gemini y hace llamadas reales. No hay:
- Tests unitarios de grading logic
- Tests de `parsePageSelection`
- Tests del CLI tokenizer
- Tests de normalizacion de preguntas
- Tests de invalidation

**Impacto**: Alto. La logica de negocio no esta verificada independientemente de la AI.

## 4. `Effect.orDie` en handlers HTTP

**Problema**: Todos los handlers usan `.pipe(Effect.orDie)`, lo que convierte errores tipados (not found, type mismatch) en defectos no manejados. Un `ArtifactNotFound` se convierte en un crash 500 en vez de un 404.

```typescript
// handlers.ts:31
.handle("get", ({ params }) => materials.get(params.id).pipe(Effect.orDie));
```

**Impacto**: Alto. UX rota: errores crudos en vez de mensajes utiles.

## 5. UI basica y sin personalidad

**Problema**: La UI es funcional pero genérica:
- Sin branding fuerte ni logo real (solo una "P" en un cuadrado)
- Sin animaciones ni transiciones
- Sin estados de carga optimistas
- Sin responsive design pulido
- El layout es un grid rigido de 3 columnas

**Impacto**: Medio-alto. La primera impresion es de prototipo, no de producto.

## 6. Sin upload de PDFs desde la web

**Problema**: Los PDFs deben copiarse manualmente a `.data/materials/pdfs/` via filesystem. No hay forma de subir PDFs desde la UI.

**Impacto**: Alto. Rompe el flujo de usuario: un estudiante no tiene acceso al filesystem del server.

## 7. Single-session: una sola conversacion

**Problema**: El `TutorChatService` crea una unica sesion compartida. Todos los usuarios ven el mismo chat. El historial del chat vive solo en memoria del browser (`useState`).

**Impacto**: Medio-alto. No hay persistencia de conversaciones ni historial.

## 8. Sin observabilidad del agente

**Problema**: No hay:
- Logs estructurados de tool calls
- Metricas de latencia por step
- Trazas de conversaciones
- Dashboard de uso del agente
- Alertas de errores

El agente es una caja negra: si algo falla, solo se ve el error crudo.

## 9. Grading de short-answer demasiado simplista

**Problema**: La correccion de short-answer es `normalize(answer) === normalize(expectedAnswer)`. Esto falla con:
- Sinonimos ("fuerza" vs "fuerza neta")
- Variaciones ("H2O" vs "agua")
- Parcial matches
- Respuestas conceptualmente correctas pero textualmente diferentes

**Impacto**: Medio. Los tests con short-answer daran falsos negativos.

## 10. Sin manejo de errores en la UI

**Problema**: Los errores del chat son strings crudos. No hay:
- Toasts/notifications para errores
- Retry logic para streaming fallido
- Estados de error con acciones ("Intentar de nuevo")
- Diferenciacion entre errores de red vs errores de AI

## 11. El chat no tiene contexto de artifacts

**Problema**: Cuando el usuario abre un artifact en el workspace, el chat no sabe cual esta viendo. No hay forma de preguntar "explicame la pregunta 3 de este quiz" sin copiar el contenido manualmente.

## 12. Sin feedback loop post-quiz

**Problema**: Despues de resolver un quiz, no hay:
- Resumen visual de resultados
- Sugerencia de repasar conceptos fallados
- Opcion de generar un quiz nuevo sobre los temas fallidos
- Historico de intentos con progreso

## 13. `academic-tutor.ts` como entrypoint CLI acopla infraestructura

**Problema**: El archivo `academic-tutor.ts` hace de entrypoint CLI y ademas contiene `makeAcademicTutorHarness`. Esto acopla la configuracion de layers (infra) con la construccion del harness (dominio).

## 14. Sin rate limiting ni manejo de quota

**Problema**: El agente puede hacer hasta 8 tool calls por mensaje, cada una potencialmente llamando a Gemini. No hay rate limiting, backoff, ni manejo de quota de API.

## 15. Persistencia por filesystem sin concurrencia

**Problema**: Si dos requests llegan simultaneamente, los JSON files pueden corromperse. No hay locking, atomicidad ni transacciones.

**Impacto**: Bajo (es un challenge), pero seria bloqueante para produccion.
