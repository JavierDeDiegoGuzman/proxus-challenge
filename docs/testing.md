# Testing y QA

## Checks automáticos

Desde la raíz:

```bash
pnpm run typecheck
pnpm --filter @proxus/web run build
pnpm --filter @proxus/server run test:openrouter-agent
pnpm --filter @proxus/server run test:pdf-processor
```

Para el procesador Python:

```bash
cd services/pdf-processor
uv run ruff check .
uv run ruff format --check .
uv run pytest
```

La suite de OpenRouter usa un cliente determinista y no necesita API key. Comprueba configuración, petición básica, errores tipados, streaming y cancelación.

## QA manual recomendado

1. Arranca `services/pdf-processor` siguiendo su README.
2. Arranca backend y web con `pnpm run dev`.
3. Abre `http://localhost:5173` y crea un proyecto.
4. Sube un PDF textual de al menos dos páginas.
5. Verifica que cada página aparece separada, numerada y con texto seleccionable.
6. Crea highlights dentro de una página y atravesando dos páginas; comprueba que siguen asociados al texto correcto.
7. Crea, edita y elimina notas asociadas a una selección.
8. Envía mensajes en dos proyectos y comprueba que el chat dummy mantiene historiales separados.
9. Prueba un PDF inválido y verifica que aparece el error estructurado del backend.
10. Verifica el stream del tutor fuera de la UI:

    ```bash
    curl --no-buffer \
      --header 'content-type: application/json' \
      --data '{"messages":[],"input":"Explain derivatives briefly."}' \
      http://localhost:3000/api/tutor/chat/stream
    ```

El QA manual del endpoint del tutor requiere una `.env` con `OPENROUTER_API_KEY` válida y un `OPENROUTER_MODEL` disponible. La integración del componente `Chat` con ese endpoint sigue pendiente.

## Qué reportar

- Checks ejecutados y resultado.
- Flujo manual probado.
- Limitaciones conocidas.
- Si no se pudo probar OpenRouter por falta de API key, indícalo explícitamente.
