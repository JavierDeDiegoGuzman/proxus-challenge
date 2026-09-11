# Datos locales

El server usa storage local bajo `packages/server/.data`. Esa carpeta está ignorada por git y no debe subirse a la repo.

## Layout esperado

```txt
packages/server/.data/
  agent-sessions/
    <sessionId>.json
  artifacts/
    artifacts/
      <artifactId>.json
    attempts/
      <attemptId>.json
  materials/
    pdfs/
      *.pdf
  topics/
    <topicId>.json
  practice/
    <topicId>.json
  practice-open/              # respaldo heredado de práctica abierta; no se borra
    <topicId>.json
  study/
    <topicId>.json
```

## Materials

Los PDFs viven en:

```txt
packages/server/.data/materials/pdfs/
```

El repo espera que Poppler esté instalado para inspeccionar/renderizar PDFs:

- `pdfinfo`
- `pdftoppm`

El tutor puede usar:

```txt
materials list
materials view <materialId> <pages>
```

`materials view` renderiza páginas como imágenes para Gemini multimodal.

## Artifacts

Los artifacts creados por el tutor o por comandos se guardan como JSON.

Kinds:

- `note`
- `quiz`
- `test`

Attempts:

- `ungraded`
- `graded`

Las correcciones viven dentro del attempt; no hay entidad `Review` separada.

## Topics

Los temas preparados se guardan independientemente en:

```txt
packages/server/.data/topics/
```

Cada archivo contiene un registro `storageVersion: 1`, una clave de idempotencia y un `StudyTopic` con `schemaVersion: 1`, revisión, fechas y fuentes. Una fuente conserva el ID, título y nombre del PDF, su fecha observada y las páginas seleccionadas.

Las escrituras de temas se serializan por `requestId` dentro del proceso, se escriben en un temporal del mismo directorio y se renombran al destino final. Repetir una preparación idéntica recupera el tema existente; no crea otro archivo. Los directorios y formatos de artifacts/attempts no se migran ni se modifican al preparar un tema.

## Práctica y repaso

Cada tema obtiene su propio agregado en `practice/`: preguntas cerradas y abiertas generadas, sus intentos, estados FSRS y claves de idempotencia. El archivo se reemplaza de forma atómica y usa `storageVersion: 2`. Un reintento con el mismo `requestId` devuelve el mismo intento; una revisión antigua de otra pestaña se rechaza en vez de sobrescribir el progreso.

Al leer un tema, el repositorio acepta el agregado cerrado histórico (`storageVersion: 1`) y migra la práctica abierta heredada desde `practice-open/` al agregado v2. El archivo heredado se conserva intacto como respaldo; volver a arrancar o leer no vuelve a añadir sus preguntas ni intentos.

## Fase 1: lectura guiada

La lectura guiada de cada tema se guarda en `study/<topicId>.json`. Conserva los bloques generados, sus páginas fuente y las respuestas a comprobaciones de verdadero/falso o dos opciones. Las respuestas dan feedback inmediato, pero no crean ni actualizan tarjetas FSRS. Una vez generada, la lectura se recupera al reabrir o recargar y no se sustituye con una nueva generación.

La generación cubre todas las páginas asignadas al tema. El servidor las procesa secuencialmente en lotes de seis páginas por defecto; se puede ajustar con `STUDY_PAGES_PER_BATCH` (entero positivo). Es un límite técnico por llamada a Gemini, no un recorte de cobertura.

La configuración actual es `ts-fsrs@5.4.2`, retención solicitada `0.90`, pasos de corto plazo activos y azar desactivado para resultados reproducibles. No se reconstruye historial a partir de artifacts antiguos: el seguimiento comienza al responder una pregunta de la fase 4.

## Reset local

Para limpiar datos generados, para el server y borra selectivamente:

```bash
rm -rf packages/server/.data/artifacts
rm -rf packages/server/.data/agent-sessions
rm -rf packages/server/.data/topics
```

No borres `materials/pdfs` si quieres conservar PDFs de prueba.

## Añadir contenidos para empezar

No hay seed data commiteada dentro de `.data`. Para probar el flujo con tus propios materiales locales:

```bash
mkdir -p packages/server/.data/materials/pdfs
cp /ruta/a/un-pdf-publico-o-sintetico.pdf packages/server/.data/materials/pdfs/
```

Después arranca el server y pide al tutor:

```bash
pnpm --filter @proxus/server run agent:tutor "list my uploaded materials"
pnpm --filter @proxus/server run agent:tutor "Crea un quiz corto usando los materiales disponibles"
```

Usa PDFs públicos, sintéticos o propios. No uses apuntes privados, exámenes no autorizados, datos de estudiantes ni documentación propietaria en una PR.

## Estrategia recomendada si quieres aportar datos demo

No commitees `packages/server/.data`. Si una mejora necesita contenido de ejemplo, preferimos una de estas opciones:

1. Añadir fixtures públicos/sintéticos fuera de `.data`, por ejemplo:

   ```txt
   packages/server/fixtures/materials/demo.pdf
   packages/server/fixtures/artifacts/*.json
   ```

2. Añadir un script tipo `seed:demo` que copie o genere esos fixtures hacia `.data`.
3. Documentar el origen/licencia del material demo.

## Semillas

No dependas de datos locales no versionados para una feature crítica. Si tu cambio requiere datos de ejemplo, documenta cómo crearlos o añade un script pequeño que los genere sin secretos.
