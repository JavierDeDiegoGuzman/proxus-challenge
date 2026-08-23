# Testing y QA

## Checks automáticos

Desde la raíz:

```bash
pnpm run typecheck
pnpm --filter @proxus/web run build
```

Para backend solamente:

```bash
pnpm --filter @proxus/server run typecheck
pnpm --filter @proxus/server run test:pdf-processor
```

## Evals / smoke tests AI

Requieren `.env` con `OPENROUTER_API_KEY`.

```bash
pnpm --filter @proxus/server run eval:tutor:artifact-authoring
pnpm --filter @proxus/server run agent:tutor "Crea un quiz corto de una pregunta sobre variables cualitativas"
```

## QA manual recomendado

1. Arranca app completa:

   ```bash
   pnpm run dev
   ```

2. Arranca `services/pdf-processor` siguiendo su README.
3. Abre `http://localhost:5173`.
4. Crea un proyecto y sube un PDF con al menos dos páginas.
5. Verifica que cada página aparece en una superficie separada y numerada en su parte inferior.
6. Crea un highlight dentro de una página y otro con una selección que atraviese dos páginas; comprueba que ambos siguen asociados al texto correcto.
7. Comprueba que la sidebar lista materiales y artifacts.
8. Pide al tutor crear un quiz.
9. Selecciona el artifact creado.
10. Responde preguntas y envía intento.
11. Verifica:
   - score total,
   - corrección por pregunta,
   - opción `try again`,
   - layout sin workspace cuando no hay artifact seleccionado.

## Qué reportar en una entrega

- Checks ejecutados y resultado.
- Flujo manual probado.
- Limitaciones conocidas.
- Si no se pudo probar AI por falta de API key, indícalo explícitamente.
