# Mejoras Implementadas

---

## Mejoras mayores

### 1. Ocultar tool calls del chat (UX)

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
V
---
