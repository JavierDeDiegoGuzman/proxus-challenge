# Propuestas de Mejora — Priorizadas

Cada propuesta esta evaluada en tres dimensiones:
- **Impacto**: cuanto valor aporta al producto/evaluacion
- **Esfuerzo**: complejidad de implementacion
- **Factor sorpresa**: cuanto impresiona al equipo de Proxus

---

## 1. Upload de PDFs desde la web con drag & drop

**Que**: Endpoint `POST /api/materials/upload` + zona de drag & drop en la sidebar.

**Valor de producto**: Transforma la app de un prototipo de developer a un producto usable por un estudiante real. Elimina la barrera de tener que acceder al filesystem.

**Factor sorpresa**: Alto. Demuestra que piensas en el usuario final, no solo en la infraestructura.

**Esfuerzo**: Bajo-medio. `FormData` + `FileReader` + `FileSystem.writeFile`.

**Archivos afectados**: shared (nuevo schema), server (handler + infra), web (UI upload zone).

---

## 2. Dashboard de progreso del estudiante

**Que**: Panel con estadisticas de aprendizaje:
- Artifacts creados y resueltos
- Score promedio por tipo de artefacto
- Temas dominados vs pendientes
- Evolucion temporal de resultados

**Valor de producto**: Convierte la app de una herramienta de practica puntual en un sistema de seguimiento educativo. Los estudiantes vuelven para ver su progreso.

**Factor sorpresa**: Muy alto. Es una feature de producto real que cambia la propuesta de valor.

**Esfuerzo**: Medio. Requiere nuevo endpoint de estadisticas, calculos sobre attempts, y componente React.

**Archivos afectados**: shared (schemas de stats), server (nuevo domain service + handler), web (nuevo componente Dashboard).

---

## 3. Adaptive Learning: quizzes que aprenden de tus errores

**Que**: Cuando el estudiante falla preguntas, el tutor analiza los patrones de error y genera quizzes de refuerzo enfocados en las areas debiles.

**Valor de producto**: Esto es lo que diferencia un tutor inteligente de un generador de quizzes. El agente detecta: "Fallas mucho en estadistica descriptiva, te creo un quiz de refuerzo sobre media, mediana y moda".

**Factor sorpresa**: Muy alto. Es AI de verdad aplicada a educacion, no solo un wrapper de LLM.

**Esfuerzo**: Medio-alto. Nueva skill para el agente, analisis de attempts, nuevo tool o comando.

**Archivos afectados**: server (nueva skill, nuevo comando, analisis de patterns), shared (schemas de learning profile).

---

## 4. Eliminacion de schemas duplicados

**Que**: Hacer que `packages/server/src/domain/artifacts/artifact.ts` re-exporte e importe los schemas de `packages/shared/src/schemas/artifact.ts` en vez de redefinirlos.

**Valor de producto**: Cero impacto visible para el usuario, pero demuestra criterio arquitectonico. Elimina el riesgo de drift y hace el codebase mas mantenible.

**Factor sorpresa**: Medio. Es una mejora tecnica que demuestra seniority.

**Esfuerzo**: Bajo. Principalmente refactoring de imports y eliminacion de duplicados.

**Archivos afectados**: server/domain/artifacts/artifact.ts (dejar de duplicar, importar de shared).

---

## 5. Mover `gemini.ts` a infra y reorganizar capas

**Que**: Mover `packages/server/src/domain/agents/gemini.ts` a `packages/server/src/infra/agents/gemini.ts` y actualizar todas las importaciones.

**Valor de producto**: Mejora la consistencia arquitectonica. El dominio queda limpio de detalles de infraestructura.

**Factor sorpresa**: Bajo-medio. Es una mejora de higiene que muestra atencion al detalle.

**Esfuerzo**: Bajo. Mover archivo + actualizar imports.

---

## 6. Error handling robusto: reemplazar Effect.orDie

**Que**: Implementar error mapping en handlers para convertir errores tipados en respuestas HTTP apropiadas:
- `ArtifactNotFound` → 404
- `MaterialNotFound` → 404
- `ArtifactTypeMismatch` → 422
- `InvalidPageRange` → 400

**Valor de producto**: Los errores se convierten en mensajes utiles en la UI en vez de pantallazos.

**Factor sorpresa**: Medio. Demuestra que entiendes HTTP y que piensas en el consumidor de la API.

**Esfuerzo**: Bajo-medio. Requiere mapear errores a status codes en cada handler.

---

## 7. Tests unitarios para logica de negocio

**Que**: Anadir tests para:
- `gradeAttempt` (grading logic)
- `parsePageSelection` (page range parser)
- `tokenize` (CLI tokenizer)
- `normalizeCreateArtifactInput` (input normalization)
- `scoreAutoCorrections` / `scoreQuestionCorrections` (scoring)

**Valor de producto**: La logica core queda verificada independientemente de la AI.

**Factor sorpresa**: Medio-alto. Es inesperado en un challenge y demuestra rigor.

**Esfuerzo**: Bajo-medio. La logica es pura y testeable.

---

## 8. Multi-sesion con historial persistente

**Que**: El sistema ya tiene `FileSessionRepository`, pero la web no lo usa. Anadir:
- Lista de sesiones anteriores en la sidebar
- Boton "Nueva conversacion"
- Persistencia del historial del chat en el server

**Valor de producto**: Los estudiantes pueden tener conversaciones tematicas separadas ("Estudio algebra", "Repaso estadistica") y retomar donde lo dejaron.

**Factor sorpresa**: Medio-alto. Convierte la app de single-use a multi-session.

**Esfuerzo**: Medio. El backend ya tiene la infraestructura; falta la UI y el endpoint de listado.

---

## 9. Grading inteligente con AI para short-answer

**Que**: Usar Gemini para evaluar respuestas short-answer en vez de comparacion de strings. El agente compara la respuesta del estudiante con la esperada y da un score de 0 a maxScore con feedback detallado.

**Valor de producto**: Los short-answer pasan de ser casi inutiles a ser una herramienta potente. "La fotosintesis es el proceso de las plantas" deberia puntuar aunque la respuesta esperada sea "Proceso por el cual las plantas convierten luz en energia".

**Factor sorpresa**: Alto. Es un uso inteligente de AI que mejora sustancialmente la experiencia.

**Esfuerzo**: Medio. Nuevo comando `artifacts grade-ai <attemptId>` que use Gemini para las short-answer.

---

## 10. Rediseño completo de la UI

**Que**: Pasar de la UI actual "vibecodeada" a un diseno de producto real:
- Landing/onboarding cuando no hay materiales
- Animaciones y transiciones suaves
- Toast notifications para acciones
- Responsive design pulido
- Estados de carga optimistas
- Microinteracciones (hover, focus, active)

**Valor de producto**: La primera impresion es crucial. Un producto que se ve bien genera confianza y engagement.

**Factor sorpresa**: Alto si se hace bien. La documentacion dice explicitamente que la UI esta "vibecodeada" y esperan que se mejore.

**Esfuerzo**: Medio-alto. Requiere rediseno visual y componentes mas pulidos.

---

## 11. Contexto de artifact en el chat

**Que**: Cuando el usuario tiene un artifact abierto en el workspace, el chat sabe cual es y puede responder preguntas contextuales:
- "Explicame la pregunta 3"
- "Dame una pista para la segunda pregunta"
- "Crea un quiz mas dificil sobre este mismo tema"

**Valor de producto**: El chat y el workspace dejan de ser silos independientes. La experiencia se siente integrada.

**Factor sorpresa**: Medio-alto. Es una feature de UX que demuestra vision de producto.

**Esfuerzo**: Bajo-medio. Pasar el artifactId al contexto del prompt del agente.

---

## 12. Feedback loop post-quiz

**Que**: Despues de corregir un quiz, el sistema:
1. Muestra un resumen visual con graficos
2. Identifica los conceptos fallados
3. Sugiere: "Quieres que cree un quiz de refuerzo sobre X?"
4. Enlaza a la nota/artefacto donde se explica el concepto

**Valor de producto**: Cierra el ciclo de aprendizaje: practicar → fallar → entender → re-practicar.

**Factor sorpresa**: Alto. Es pedagogia aplicada, no solo tecnologia.

**Esfuerzo**: Medio. Nuevo componente de resultados + skill de refuerzo.

---

## 13. Observabilidad del agente

**Que**: Logs estructurados + endpoint de trazas:
- `/api/agent/traces` — lista de ejecuciones del agente
- Cada traza incluye: prompt, tool calls, latencias, resultado
- UI para inspeccionar trazas (para desarrolladores)

**Valor de producto**: Permite debuggear el comportamiento del agente, detectar patrones de error y mejorar prompts.

**Factor sorpresa**: Medio. Es una mejora de ingenieria que muestra madurez.

**Esfuerzo**: Medio. Requiere nuevo servicio de tracing y UI de developer.

---

## Tabla resumen

| # | Propuesta | Impacto | Esfuerzo | Sorpresa |
|---|-----------|---------|----------|----------|
| 1 | Upload PDFs web | Alto | Bajo | Alto |
| 2 | Dashboard progreso | Alto | Medio | Muy alto |
| 3 | Adaptive Learning | Muy alto | Medio-alto | Muy alto |
| 4 | Eliminar schemas duplicados | Bajo (visible) | Bajo | Medio |
| 5 | Mover gemini.ts a infra | Bajo | Bajo | Bajo |
| 6 | Error handling robusto | Medio | Bajo | Medio |
| 7 | Tests unitarios | Medio | Bajo | Medio-alto |
| 8 | Multi-sesion | Medio-alto | Medio | Medio-alto |
| 9 | Grading AI short-answer | Alto | Medio | Alto |
| 10 | Rediseno UI | Alto | Medio-alto | Alto |
| 11 | Contexto artifact en chat | Medio-alto | Bajo | Medio-alto |
| 12 | Feedback loop post-quiz | Alto | Medio | Alto |
| 13 | Observabilidad agente | Medio | Medio | Medio |
