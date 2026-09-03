# Mejoras implementadas

## Mejoras principales

### 1. Gestor de materiales

Se ha añadido un gestor completo de materiales accesible desde el botón **«Manage»** de la sidebar.

Ahora permite:

* Subir PDFs al directorio actual.
* Renombrar archivos.
* Eliminar archivos con confirmación.
* Crear subdirectorios.
* Navegar entre directorios mediante breadcrumbs.
* Mover archivos entre directorios o a la raíz.
* Descargar los PDFs originales.

Antes, los PDFs tenían que copiarse manualmente a `.data/materials/pdfs` y no podían organizarse ni gestionarse desde la aplicación.

**Backend:** se añadieron métodos al `MaterialRepository` para subir, renombrar, eliminar, mover y gestionar directorios, junto con los endpoints necesarios.

**Frontend:** se creó `MaterialManager` y se integró en `App.tsx` y `Sidebar.tsx`.

**Archivos principales:**

* `packages/shared/src/schemas/material.ts`
* `packages/shared/src/api/materials.ts`
* `packages/server/src/domain/materials/material.ts`
* `packages/server/src/infra/materials/file-material-repository.ts`
* `packages/server/src/transport/http/handlers.ts`
* `packages/server/src/transport/http/server.ts`
* `packages/web/src/components/MaterialManager.tsx`
* `packages/web/src/components/Sidebar.tsx`
* `packages/web/src/App.tsx`

### 2. Visor de materiales PDF

Los materiales ahora pueden leerse directamente dentro de la aplicación.

Al seleccionar un PDF, se abre un visor que:

* Renderiza todas las páginas.
* Muestra el progreso de carga.
* Va mostrando cada página en cuanto termina de renderizarse.
* Guarda el resultado en memoria para evitar renderizarlo de nuevo al abrirlo.

El backend utiliza Poppler (`pdftoppm`) y ofrece tanto un endpoint para obtener las páginas como un stream NDJSON para enviarlas progresivamente.

**Archivos principales:**

* `packages/shared/src/api/materials.ts`
* `packages/server/src/domain/materials/material.ts`
* `packages/server/src/infra/materials/file-material-repository.ts`
* `packages/server/src/transport/http/handlers.ts`
* `packages/server/src/transport/http/server.ts`
* `packages/web/src/domain/materials/stream.ts`
* `packages/web/src/components/MaterialViewer.tsx`
* `packages/web/src/components/Sidebar.tsx`

### 3. Tests aleatorios

Los tests ahora se generan con **20 preguntas**.

En cada sesión:

* Se seleccionan 10 preguntas aleatoriamente.
* Se registra el número de respuestas correctas e incorrectas por pregunta.


### 4. Artifacts de ensayo

Se ha añadido un nuevo tipo de artifact: **`essay`**.

Incluye:

* 10 preguntas de respuesta corta.
* Editor para escribir las respuestas.
* Corrección automática mediante Gemini.
* Puntuación de 0 a 1 por pregunta.
* Feedback y sugerencias de mejora.
* Nuevo comando CLI `artifacts submit-essay`.

**Archivos principales:**

* `packages/shared/src/schemas/artifact.ts`
* `packages/shared/src/api/artifacts.ts`
* `packages/server/src/domain/artifacts/artifact.ts`
* `packages/server/src/domain/artifacts/essay-grader.ts`
* `packages/server/src/infra/artifacts/file-artifact-repository.ts`
* `packages/server/src/transport/http/handlers.ts`
* `packages/server/src/transport/http/server.ts`
* `packages/server/src/transport/cli/artifact-commands.ts`
* `packages/web/src/components/EssayWorkspace.tsx`
* `packages/web/src/components/ArtifactWorkspace.tsx`

### 5. Organización de materiales por directorios

La sidebar ahora muestra los materiales mediante un **árbol de directorios** en lugar de una lista plana.

Cada carpeta y archivo puede expandirse o contraerse, y los materiales pueden abrirse directamente desde el árbol.

---

## Mejoras de UX

### 6. Mejoras en el chat

Se han añadido varias mejoras de usabilidad:

* **Enter** envía el mensaje.
* **Shift + Enter** añade un salto de línea.
* El textarea se limpia inmediatamente al enviar.
* El chat hace autoscroll cuando llegan mensajes nuevos.
* El autoscroll se desactiva si el usuario sube manualmente.
* Aparece un botón para volver rápidamente al final del chat.
* Los tool calls internos del agente permanecen ocultos.
* Se muestra un indicador de «pensando» mientras el agente procesa.

**Archivo principal:** `Chat.tsx`.

### 7. Navegación entre tutor, materiales y artifacts

Al abrir un material o artifact, el chat se oculta y el contenido ocupa toda la vista.

Un botón flotante **«+»** permite volver al tutor.

El chat se oculta mediante CSS en lugar de desmontarse, por lo que se conserva el historial y la posición del scroll.

**Archivos:** `App.tsx`, `Sidebar.tsx`.

### 8. Mejoras en la sidebar

Los artifacts ahora muestran únicamente:

* Título.
* Tipo como subtítulo.

Se elimina el ID interno, que no aporta información útil al usuario.

Además, el logo/título de la sidebar permite volver al tutor principal.

**Archivo:** `Sidebar.tsx`.

### 9. Eliminación de artifacts

Se ha añadido la posibilidad de eliminar artifacts directamente desde la sidebar.

Incluye:

* Endpoint `DELETE /artifacts/:id`.
* Icono de papelera.
* Confirmación inline.
* Limpieza automática de la selección si se elimina el artifact activo.
