# Testing y QA

## Checks automáticos

Desde la raíz:

```bash
pnpm run typecheck
pnpm --filter @proxus/web run build
pnpm --filter @proxus/web run test:stream
pnpm --filter @proxus/server run test:openrouter-agent
pnpm --filter @proxus/server run test:pdf-assistant
pnpm --filter @proxus/server run test:pdf-processor
```

Para el procesador Python:

```bash
cd services/pdf-processor
uv run ruff check .
uv run ruff format --check .
uv run pytest
```

Las suites AI usan doubles deterministas y no necesitan API key. Comprueban configuración, contexto PDF, routing de skills, tools, streaming, cancelación, persistencia y parsing NDJSON.

## QA manual recomendado

1. Arranca `services/pdf-processor` siguiendo su README.
2. Arranca backend y web con `pnpm run dev`.
3. Abre `http://localhost:5173` y crea un proyecto.
4. Sube un PDF textual de al menos dos páginas.
5. Verifica que cada página aparece separada, numerada y con texto seleccionable.
6. Crea highlights dentro de una página y atravesando dos páginas; comprueba que siguen asociados al texto correcto.
7. Ejecuta `Summarize`, `Expand` y `Simplify`; comprueba que cada nota aparece inmediatamente y su contenido crece mediante snapshots.
8. Cierra Notes o elimina una nota durante generación y comprueba que queda cancelada sin afectar las demás.
9. Envía mensajes en dos proyectos y comprueba que `/api/chat` responde progresivamente y mantiene historiales separados.
10. Cierra Chat durante una respuesta y comprueba que el mensaje queda marcado como cancelado.
11. Prueba un PDF inválido y verifica que aparece el error estructurado del backend.
12. Verifica el stream del tutor general fuera de la UI:

    ```bash
    curl --no-buffer \
      --header 'content-type: application/json' \
      --data '{"messages":[],"input":"Explain derivatives briefly."}' \
      http://localhost:3000/api/tutor/chat/stream
    ```

El QA manual de AI requiere una `.env` con `OPENROUTER_API_KEY` válida y un `OPENROUTER_MODEL` disponible. `expand` y el chat PDF pueden ejecutar web search y generar coste según el modelo/proveedor configurado.

## Qué reportar

- Checks ejecutados y resultado.
- Flujo manual probado.
- Limitaciones conocidas.
- Si no se pudo probar OpenRouter por falta de API key, indícalo explícitamente.
