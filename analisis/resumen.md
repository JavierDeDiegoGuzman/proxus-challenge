# Proxus — Resumen Ejecutivo

## Que es Proxus

Proxus es un **tutor academico asistido por IA** que permite a estudiantes interactuar con materiales PDF de estudio, generar artefactos de aprendizaje (notas, quizzes y tests) y resolver ejercicios con correccion automatica.

Es un **MVP funcional** disenado como base para demostrar criterio de producto, arquitectura fullstack y uso pragmatico de IA. No es una aplicacion terminada: esta disenada para que un candidato a Product Engineer la evolucione.

## Proposito del proyecto

La app resuelve un problema educativo concreto: **transformar material PDF estatico en experiencias de aprendizaje interactivas**. El flujo principal es:

1. El estudiante sube PDFs (apuntes, slides, lecturas)
2. Pide al tutor IA que cree un quiz, test o nota basado en paginas concretas
3. Resuelve el artefacto desde la UI
4. Recibe correcciones automaticas y feedback

## Stack tecnico

| Capa | Tecnologia |
|------|-----------|
| Runtime | Node.js 20+ |
| Backend framework | Effect v4 beta + Effect HTTP API |
| AI | Google Gemini (gemini-2.5-flash) |
| Frontend | React 19 + Vite 8 + Tailwind v4 |
| Estado cliente | `@effect/atom-react` |
| Streaming | NDJSON sobre `fetch` nativo |
| PDFs | Poppler (`pdfinfo`, `pdftoppm`) |
| Package manager | pnpm 10 (workspaces) |
| Lenguaje | TypeScript (strict) |
| OpenAPI | Effect HTTP API + Scalar docs |

## Estructura del monorepo

```txt
packages/
  shared/        Contratos HTTP y schemas compartidos entre server y web
  server/        Backend Node + Effect: dominio, infraestructura y transporte
  web/           UI React + Vite + proxy /api hacia el backend
  ai-google/     Integracion local con Gemini para Effect AI
```

## Componentes principales

### Backend (server)

- **TutorChatService**: servicio principal que orquesta el agente tutor
- **AgentHarness**: framework de agente con skills y CLI tools
- **Materials Domain**: gestion de PDFs (listado, renderizado de paginas via Poppler)
- **Artifacts Domain**: creacion de notas/quizzes/tests, sumision de respuestas, correccion
- **Gemini Adapter**: adaptador de LanguageModel para Google Gemini

### Frontend (web)

- **Sidebar**: listado de materiales y artefactos
- **Chat**: interfaz conversacional con streaming NDJSON
- **ArtifactWorkspace**: workspace para visualizar notas y resolver quizzes/tests

### Datos

Persistencia local por filesystem en `packages/server/.data/`:

```txt
.data/
  materials/pdfs/     PDFs subidos
  artifacts/          Artefactos creados (JSON)
  agent-sessions/     Sesiones del agente (JSON)
```

## Modelo de negocio

El producto se posiciona como un **asistente educativo inteligente** que:
- Reduce la carga de crear material de practica
- Personaliza quizzes/tests segun el material del estudiante
- Proporciona feedback inmediato
- Libera al docente de la correccion mecanica

## Estado actual

- Arquitectura funcional con separacion limpia de capas
- Agente operativo con Gemini
- UI funcional pero basica ("vibecodeada" segun la propia documentacion)
- Un eval de artifact authoring implementado
- Sin tests unitarios tradicionales
- Sin autenticacion ni base de datos (deliberadamente)
