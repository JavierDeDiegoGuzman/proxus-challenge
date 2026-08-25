# ProxIA

Aplicación fullstack para extraer valor de documentos PDF mediante un workspace de lectura y un asistente de estudio basado en IA.

ProxIA permite subir un PDF, leer su contenido estructurado, subrayar fragmentos, crear notas manuales o generadas, conversar sobre el documento y explorar sus conceptos mediante un grafo de conocimiento.

Enlace de demostración: [https://drive.google.com/file/d/1Nheazzx1RONDn4uby_52Ef9ymM6xQaw8/view?usp=sharing](https://drive.google.com/file/d/1Nheazzx1RONDn4uby_52Ef9ymM6xQaw8/view?usp=sharing)

## Stack

- Monorepo con `pnpm` workspaces.
- Backend público en Node.js, TypeScript, Effect v4 beta y Effect HTTP API.
- Frontend en React 19, Vite, Tailwind v4 y `@effect/atom-react`.
- Contratos HTTP compartidos en `packages/shared`.
- OpenRouter como gateway para los modelos de IA.
- Microservicio privado en Python, FastAPI y Docling para la extracción y el análisis de PDFs.
- Persistencia local en `packages/server/.data`, ignorada por Git.
- Poppler (`pdfinfo` y `pdftoppm`) para inspeccionar y renderizar PDFs.

El navegador solo se comunica con el backend TypeScript mediante `/api`. El backend llama al procesador Python y a OpenRouter; el procesador PDF no debe exponerse directamente al navegador.

## Estructura

```text
packages/
  shared/      # Schemas y contratos HTTP compartidos
  server/      # Backend TypeScript, asistente PDF y persistencia local
  web/         # Aplicación React y proxy de desarrollo para /api

services/
  pdf-processor/  # Extracción y análisis de PDFs con FastAPI y Docling
```

## Requisitos

- Node.js 20 o superior.
- `pnpm` 10.23.0.
- Docker para ejecutar el procesador de PDFs. Como alternativa, CPython 3.12 y `uv`.
- Poppler instalado en el sistema donde se ejecuta el backend; `pdfinfo` y `pdftoppm` deben estar disponibles en `PATH`.
- Una API key de OpenRouter con acceso al modelo configurado.

## Configuración

Desde la raíz del repositorio, instala las dependencias y crea el archivo de entorno:

```bash
pnpm install
cp .env.example .env
```

Configura como mínimo las credenciales y modelos de los dos procesos que utilizan OpenRouter:

```dotenv
TYPESCRIPT_BACKEND_OPENROUTER_API_KEY=...
TYPESCRIPT_BACKEND_OPENROUTER_MODEL=openai/gpt-5.6-terra

PDF_PROCESSOR_OPENROUTER_API_KEY=...
PDF_PROCESSOR_OPENROUTER_MODEL=openai/gpt-5.6-terra
```

La misma API key puede utilizarse en ambas variables. En este proyecto se ha seleccionado `openai/gpt-5.6-terra`, que es el modelo recomendado tanto para el asistente del backend como para la generación del grafo de conocimiento.

El resto de valores de `.env.example` define los puertos, timeouts, límites de los PDFs y niveles de razonamiento. Todos los componentes usan exclusivamente las variables con prefijos `TYPESCRIPT_BACKEND_`, `PDF_PROCESSOR_` y `WEB_` declaradas en ese archivo.

## Build y despliegue del procesador Docker

Construye la imagen desde la raíz. El build instala las dependencias de producción e incluye los modelos de layout y tablas requeridos por Docling:

```bash
docker build \
  --tag proxus-pdf-processor \
  ./services/pdf-processor
```

Despliega el contenedor en segundo plano con la configuración de la `.env` raíz:

```bash
docker run --detach \
  --name proxus-pdf-processor \
  --restart unless-stopped \
  --publish 127.0.0.1:8000:8000 \
  --env-file .env \
  proxus-pdf-processor
```

El puerto se publica únicamente en la interfaz local para mantener el procesador privado. Comprueba que el servicio está listo antes de iniciar la aplicación:

```bash
curl --fail http://127.0.0.1:8000/health
```

Comandos habituales para operar el contenedor:

```bash
docker logs --follow proxus-pdf-processor
docker stop proxus-pdf-processor
docker start proxus-pdf-processor
```

El procedimiento alternativo sin Docker está documentado en [`services/pdf-processor/README.md`](./services/pdf-processor/README.md).

## Lanzar el proyecto

Con el procesador PDF en ejecución, inicia el backend y la web desde la raíz:

```bash
pnpm run dev
```

Este comando inicia en paralelo:

- Web: <http://localhost:5173>
- API TypeScript: <http://localhost:3000>
- Documentación OpenAPI/Scalar: <http://localhost:3000/docs>
- Especificación OpenAPI: <http://localhost:3000/openapi.json>

`pnpm run dev` no construye ni inicia el procesador Python; su contenedor debe estar ejecutándose por separado.

También se pueden iniciar ambos paquetes en terminales independientes:

```bash
pnpm --filter @proxus/server run dev
pnpm --filter @proxus/web run dev
```

## Build de la web

Ejecuta primero las comprobaciones de TypeScript y después genera los assets de producción:

```bash
pnpm run typecheck
pnpm --filter @proxus/web run build
```

El resultado se escribe en `packages/web/dist`. Al servir esos archivos en producción, el servidor web o reverse proxy debe dirigir las solicitudes `/api` al backend TypeScript.

El repositorio solo proporciona una imagen Docker para `pdf-processor`. Actualmente no incluye una imagen de producción para el backend TypeScript ni un servidor estático para `packages/web/dist`; `pnpm run dev` es el flujo de ejecución local.

## Comprobaciones

```bash
pnpm run typecheck
pnpm --filter @proxus/web run build
pnpm --filter @proxus/web run test:pdf-selection
pnpm --filter @proxus/web run test:stream
pnpm --filter @proxus/web run test:knowledge-graph
pnpm --filter @proxus/server run test:openrouter-agent
pnpm --filter @proxus/server run test:pdf-assistant
pnpm --filter @proxus/server run test:pdf-processor
```

Para comprobar el procesador Python:

```bash
cd services/pdf-processor
uv run ruff check .
uv run pytest
```

## Datos locales

El backend guarda materiales, documentos canónicos, análisis, grafos y artefactos bajo `packages/server/.data`. Este directorio está ignorado por Git y no debe utilizarse para almacenar o compartir PDFs privados, exámenes no autorizados ni otros datos sensibles.
