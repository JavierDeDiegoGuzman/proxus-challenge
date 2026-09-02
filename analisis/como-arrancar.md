# Como Arrancar el Proyecto

1) Node.js 20+
   Verificar: "node --version"
   Debe ser v20 o superior. Si no, descargar de https://nodejs.org

2) pnpm
   Instalar: "npm install -g pnpm"
   Verificar: "pnpm --version" debe ser 10.x

3) Poppler (para PDFs)
   Instalar en WSL: "sudo apt install poppler-utils"
   Verificar: "pdfinfo -v" y "pdftoppm -v"

4) API Key de Google Gemini
   Obtener en https://aistudio.google.com (gratuita)
    
5) Instalar dependencias
   Ejecutar: "pnpm install"

6) Configurar entorno
   Copiar: "cp .env.example .env"
   Editar .env y anadir:
   - GOOGLE_GENERATIVE_AI_API_KEY=tu_api_key_aqui
   - GEMINI_MODEL=gemini-2.5-flash

7) Anadir PDFs de prueba
   Crear carpeta: "mkdir -p packages/server/.data/materials/pdfs"
   Copiar PDFs a esa carpeta (el nombre del archivo sera el materialId)

8) Arrancar la aplicacion
   Ejecutar: "pnpm run dev"
   - Server: http://localhost:3000
   - Web: http://localhost:5173

9) Verificar que funciona
   O desde CLI: "pnpm --filter @proxus/server run agent:tutor "list my uploaded materials""
   Abrir http://localhost:5173 y escribir en el chat: "List my uploaded materials"

10) Ejecutar checks
    Ejecutar: "pnpm run typecheck"
