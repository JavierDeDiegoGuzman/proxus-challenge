# Testing y QA

## Checks automáticos

Desde la raíz:

```bash
pnpm run test
pnpm --filter @proxus/server run test:typecheck
pnpm run typecheck
pnpm --filter @proxus/web run build
```

La suite offline usa `node:test` y `tsx`, un modelo simulado y directorios temporales. No necesita `.env`, Gemini ni Poppler y no toca `.data`. Cubre validación, puntuación, contratos HTTP, persistencia, presupuesto del agente, streams, temas versionados/idempotentes y fase 4: reloj FSRS (Good, Again, retraso y práctica adelantada), doble envío, conflicto de revisión y reinicio. En Windows puede usarse `corepack pnpm` en lugar de `pnpm`.

## Prueba manual aislada (sin Gemini)

En una terminal de la raíz:

```powershell
corepack pnpm --filter @proxus/server run test:manual
```

En otra:

```powershell
$env:PROXUS_API_URL='http://127.0.0.1:3101'
corepack pnpm --filter @proxus/web run dev
```

Abrir `http://localhost:5173`. En Temas, seleccionar «Material sintético», escribir un título y pulsar **Preparar tema**. Debe abrirse con la fuente y páginas 1–3. En **Fase 4**, pulsa **Generar 3 preguntas del tema**: el generador del fixture es simulado, por lo que no hay llamada a Gemini. Responde una opción y pulsa **Responder**; el feedback muestra Good o Again y **Terminar** vuelve al chat. Recarga y vuelve a abrir el tema para comprobar que persiste. Desplegar Artifacts y abrir «Prueba técnica: dos preguntas» para comprobar que el flujo anterior sigue disponible: **Cerrar y volver al chat** conserva respuestas sin enviar y, al reabrir o recargar, las recupera. Con una respuesta no debe permitir enviar. Con «4» y «True», **Submit quiz** muestra 1/2 y las correcciones; **Try again** permite repetir. Enviar un mensaje al chat debe mostrar error y conservar el texto: el modelo del fixture falla deliberadamente. Detener con Ctrl+C. Quitar `PROXUS_API_URL` de esa terminal para volver al backend habitual.

Ver registro completo, decisiones y límites de las entregas 0–2 en el apartado 5.8 de `../PLAN-MAESTRO-PARA-IMPLEMENTAR.md` (archivo situado fuera del repositorio) y en `../DIARIO-DEL-CHALLENGE.md`.

Para backend solamente:

```bash
pnpm --filter @proxus/server run typecheck
```

## Evals / smoke tests AI

Requieren `.env` con `GOOGLE_GENERATIVE_AI_API_KEY`.

```bash
pnpm --filter @proxus/server run eval:tutor:artifact-authoring
pnpm --filter @proxus/server run agent:tutor "Crea un quiz corto de una pregunta sobre variables cualitativas"
```

Si la cuenta tiene un límite de cinco solicitudes por minuto, la evaluación completa puede espaciar sus tres casos sin reintentar operaciones:

```powershell
$env:PROXUS_EVAL_CASE_DELAY_MS='31000'
corepack pnpm --filter @proxus/server run eval:tutor:artifact-authoring
```

La pausa solo afecta a este proceso de evaluación. Un 429, una respuesta vacía o cualquier otro fallo del proveedor significa que la evaluación no ha terminado; no debe registrarse como aprobada.

## QA manual recomendado

1. Arranca app completa:

   ```bash
   pnpm run dev
   ```

2. Abre `http://localhost:5173`.
3. Comprueba que la sidebar lista materiales y artifacts.
4. Pide al tutor crear un quiz.
5. Selecciona el artifact creado.
6. Responde preguntas y envía intento.
7. Verifica:
   - score total,
   - corrección por pregunta,
   - opción `try again`,
   - layout sin workspace cuando no hay artifact seleccionado.

## Fase 1: comprobación manual

1. Sube un PDF o abre uno de los temas existentes y despliega **Estudiar** en la sidebar.
2. Pulsa **Generar** y luego **Generar lectura guiada**. Deben aparecer bloques con sus páginas fuente y una comprobación breve tras cada bloque.
3. Responde una comprobación correcta y otra incorrecta. Ambas deben mostrar feedback y permitir continuar; no deben cambiar la fase 4 ni presentar una fecha FSRS.
4. Recarga la página y vuelve a abrir **Estudiar**: los bloques y respuestas deben conservarse, y no debe aparecer una nueva generación.
5. Si Gemini falla, comprueba el aviso y vuelve a pulsar **Generar lectura guiada**; el error debe desaparecer al reintentar sin borrar contenido ya confirmado.
6. Para un PDF de más de seis páginas, comprueba que aparecen bloques con referencias tanto de las páginas iniciales como de las finales.

## Pendientes registrados — entrega 4

No se continúa la entrega 4 dentro de la fase 1. Antes de declararla cerrada quedan: un evaluador abierto inyectable con matriz determinista de casos, pruebas de concurrencia/reintentos de operaciones abiertas y una comprobación manual real con Gemini después de la migración al agregado único. Estos puntos no se han modificado ni verificado en este encargo.

## Qué reportar en una entrega

- Checks ejecutados y resultado.
- Flujo manual probado.
- Limitaciones conocidas.
- Si no se pudo probar AI por falta de API key, indícalo explícitamente.
