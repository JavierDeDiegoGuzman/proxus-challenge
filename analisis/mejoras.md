# Mejoras Implementadas

---

## Mejoras mayores

### 1. Lectura de materiales PDF en pantalla

**Problema:** Los materiales subidos solo aparecían listados en la barra lateral (título, páginas, nombre de fichero). Para leer el PDF había que abrirlo fuera de la aplicación.

**Solución:** Al hacer clic en un material se abre un visor que renderiza el PDF completo directamente en pantalla (una imagen por página, con cabecera con título y número de páginas).

- Backend: endpoint `GET /materials/:id/pages` que renderiza todas las páginas con Poppler (`pdftoppm`) reutilizando `MaterialRepository.renderPages` y el esquema compartido `MaterialPageImages`. Además, endpoint de streaming `GET /materials/:id/pages/stream` que emite eventos NDJSON (`start` → `page` por cada página renderizada → `done`) usando `MaterialRepository.streamPages`.
- Frontend: componente `MaterialViewer` que consume el stream página a página: muestra una barra de progreso con porcentaje y «Rendering X de Y páginas…», y cada página aparece en cuanto termina de renderizarse (sin esperar al documento completo). Cuando la carga termina, el resultado se cachea en memoria para no re-renderizar al reabrir el material.

**Archivos modificados:**
- `packages/shared/src/api/materials.ts`
- `packages/server/src/domain/materials/material.ts`
- `packages/server/src/infra/materials/file-material-repository.ts`
- `packages/server/src/transport/http/handlers.ts`
- `packages/server/src/transport/http/server.ts`
- `packages/web/src/domain/materials/stream.ts` (nuevo)
- `packages/web/src/components/MaterialViewer.tsx` (nuevo)
- `packages/web/src/components/Sidebar.tsx` (los materiales ahora son clicables)

---

## Mejoras menores

### 1. Enter para enviar mensaje

Enter envía el mensaje. Shift+Enter inserta salto de línea.

**Archivos:** `Chat.tsx`

### 2. Input se limpia inmediatamente al enviar

El textarea se vacía al instante (optimistic update), no espera al final del stream.

**Archivos:** `Chat.tsx`

### 3. Autoscroll del chat

El chat scrollea automáticamente hacia abajo cuando llegan mensajes nuevos. Se desactiva si el usuario sube manualmente y se reactiva al volver al fondo.

**Archivos:** `Chat.tsx`

### 4. Botón de scroll al fondo

Aparece un botón flotante cuando el usuario no está al final del chat, permitiendo volver abajo con un clic.

**Archivos:** `Chat.tsx`

### 5. Lista de artifacts sin ID y con tipo como subtítulo

Cada artifact muestra el título en negrita y el tipo como subtítulo (p. ej. «Spanish Constitution I» / «Quiz»). Se elimina la muestra del ID interno, que era ruido para el usuario.

**Archivos:** `Sidebar.tsx`

### 6. Ocultar tool calls del chat (UX)

**Problema:** El chat mostraba todos los pasos internos del agente (tool calls, tool results) como bloques `<details>` visibles. El usuario veía logs técnicos como `Tool call: load_skill`, `Tool result: cli`, etc., en lugar de una conversación natural.

**Diagnóstico:** El stream del agente emite todos los mensajes (user, tool-call, tool-result, assistant). El frontend los renderizaba todos. Esto es útil para debug pero mala UX para el usuario final. Los tool calls son un mecanismo interno del agente, no información que el estudiante necesite ver.

**Solución:** Modificar `Chat.tsx` para que `MessageBubble` retorne `null` cuando el mensaje es `tool-call` o `tool-result`. Los mensajes siguen en el estado del cliente (necesarios para el contexto de la conversación y la invalidación de caché), pero no se renderizan.

**Cambio adicional:** Añadir un `ThinkingIndicator` que muestra un indicador de escritura animado mientras el agente está procesando (entre el mensaje del usuario y la respuesta final del tutor). Se oculta automáticamente cuando el tutor responde.

**Archivos modificados:**
- `packages/web/src/components/Chat.tsx`

**Impacto:** El chat ahora se siente como una conversación real con un tutor. El usuario escribe, ve un indicador de "pensando" mientras el agente trabaja internamente, y recibe la respuesta final en lenguaje natural.

**Nota técnica:** Los tool calls siguen siendo necesarios en el flujo:
- El frontend los procesa para invalidar caché (refrescar materiales/artifacts).
- Se mantienen en el estado para preservar el contexto de la conversación al enviar el siguiente mensaje al servidor.

### 7. Eliminación de artifacts

**Problema:** Los artifacts creados por el tutor no podían eliminarse; la lista crecía sin forma de limpiarla.

**Solución:** Borrado completo de extremo a extremo con confirmación explícita:

- Backend: nuevo endpoint `DELETE /artifacts/:id`, método `deleteArtifact` en la interfaz `ArtifactRepository`, implementación en `FileArtifactRepository` (falla con `ArtifactNotFound` si no existe) y en el repositorio en memoria de los evals.
- Frontend: acción `deleteArtifactAction` (invalida la caché `artifacts`). En cada artifact aparece un icono de papelera que muestra una confirmación inline («Delete "<título>"?» con botones «Yes, delete» / «Cancel»). Si se borra el artifact seleccionado, se limpia la selección.

**Archivos modificados:**
- `packages/shared/src/api/artifacts.ts`
- `packages/server/src/domain/artifacts/artifact.ts`
- `packages/server/src/infra/artifacts/file-artifact-repository.ts`
- `packages/server/src/transport/http/handlers.ts`
- `packages/server/src/domain/agents/academic-tutor/evals/artifact-authoring.eval.ts`
- `packages/web/src/domain/artifacts/atoms.ts`
- `packages/web/src/components/Sidebar.tsx`

### 8. Tutor académico plegable (navegación material/artifact ↔ chat)

**Problema:** El chat del tutor ocupaba siempre la columna principal, compitiendo con el visor de materiales y el workspace de artifacts.

**Solución:** Al entrar en un material o en un artifact, el chat del tutor se oculta y el contenido ocupa toda la vista. En la parte inferior derecha de la barra lateral izquierda aparece un botón flotante «+» que devuelve al tutor académico ocupando la vista de nuevo (estado inicial).

**Nota técnica:** El chat se oculta con CSS (`hidden`/`contents`) en lugar de desmontarlo, para conservar el historial de la conversación, el scroll y cualquier stream en curso al cambiar de vista.

**Archivos modificados:**
- `packages/web/src/App.tsx`
- `packages/web/src/components/Sidebar.tsx`

---
