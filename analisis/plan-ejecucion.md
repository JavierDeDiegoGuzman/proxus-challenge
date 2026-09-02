# Plan de Ejecucion

Roadmap de implementacion organizado en fases. Las fases son independientes: puedes elegir cuales implementar.

---

## Fase 0: Higiene tecnica (30 min)

Preparar el codebase para cambios mayores.

| Tarea | Propuesta | Tiempo |
|-------|-----------|--------|
| Eliminar schemas duplicados | #4 | 15 min |
| Mover `gemini.ts` a infra | #5 | 10 min |
| `pnpm run typecheck` para verificar | — | 5 min |

**Resultado**: Codebase mas limpio, cero cambios visibles, base solida.

---

## Fase 1: Fundamentos de producto (1-2h)

Mejoras que cualquier usuario esperaria de un producto real.

| Tarea | Propuesta | Tiempo |
|-------|-----------|--------|
| Error handling robusto (reemplazar orDie) | #6 | 20 min |
| Upload de PDFs desde la web | #1 | 40 min |
| Multi-sesion con historial | #8 | 40 min |

**Resultado**: La app deja de ser un prototipo y empieza a parecer un producto.

---

## Fase 2: Experiencia del estudiante (2-3h)

Mejoras centradas en el ciclo de aprendizaje.

| Tarea | Propuesta | Tiempo |
|-------|-----------|--------|
| Contexto de artifact en el chat | #11 | 30 min |
| Feedback loop post-quiz | #12 | 1h |
| Grading AI para short-answer | #9 | 1h |

**Resultado**: La app ofrece una experiencia educativa completa, no solo crear quizzes.

---

## Fase 3: Producto diferencial (2-3h)

Features que sorprenden y diferencian el producto.

| Tarea | Propuesta | Tiempo |
|-------|-----------|--------|
| Dashboard de progreso | #2 | 1.5h |
| Adaptive Learning | #3 | 1.5h |

**Resultado**: La app pasa de ser un tutor generico a un sistema de aprendizaje adaptativo.

---

## Fase 4: Calidad y polish (1-2h)

| Tarea | Propuesta | Tiempo |
|-------|-----------|--------|
| Tests unitarios de logica core | #7 | 1h |
| Rediseno de la UI | #10 | 1-2h |
| Observabilidad del agente | #13 | 45 min |

**Resultado**: Codigo verificado, UI de producto real, capacidad de debug.

---

## Combinaciones recomendadas

### Combinacion A: Maximo impacto (Fase 0 + 1 + 3)
Higiene + fundamentos + producto diferencial. Ideal si quieres impresionar con features nuevas.

### Combinacion B: Fullstack completo (Fase 0 + 1 + 2)
Higiene + fundamentos + experiencia del estudiante. Ideal si quieres demostrar criterio de producto end-to-end.

### Combinacion C: Calidad tecnica (Fase 0 + 1 + 4)
Higiene + fundamentos + tests + UI. Ideal si quieres demostrar rigor de ingenieria.

### Combinacion D: Todo (Fase 0 + 1 + 2 + 3 + 4)
Si hay tiempo, esta es la entrega mas completa. Requiere 6-10h.

---

## Orden de implementacion sugerido

Independientemente de las fases elegidas, este es el orden tecnico optimo:

```txt
1. Eliminar schemas duplicados (#4)
2. Mover gemini.ts a infra (#5)
3. Error handling (#6)
4. Upload PDFs (#1)
5. Multi-sesion (#8)
6. Contexto artifact (#11)
7. Feedback loop (#12)
8. Grading AI (#9)
9. Dashboard (#2)
10. Adaptive Learning (#3)
11. Tests (#7)
12. Rediseno UI (#10)
13. Observabilidad (#13)
```

Cada paso construye sobre el anterior. Las mejoras de producto (1-10) van antes que las de calidad (11-13) porque generan mas valor visible.

---

## Checks despues de cada fase

```bash
pnpm run typecheck
pnpm --filter @proxus/web run build
pnpm --filter @proxus/server run typecheck
```

Y si hay API key disponible:

```bash
pnpm --filter @proxus/server run eval:tutor:artifact-authoring
```
