import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect } from "effect";
import { FileDailyCloseRepository } from "../src/infra/daily-close/file-daily-close-repository.ts";
import { DailyCloseRepository } from "../src/domain/daily-close/daily-close.ts";

test("un cierre se conserva, se encuentra pendiente y Retomar lo marca sin borrar la nota", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "proxus-daily-close-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const repository = await Effect.runPromise(
    Effect.service(DailyCloseRepository).pipe(
      Effect.provide(FileDailyCloseRepository.layer(directory)),
      Effect.provide(NodeServices.layer),
    ),
  );
  const saved = await Effect.runPromise(
    repository.save(
      "topic-a",
      {
        requestId: "close-1",
        note: "Repasar el ejemplo",
        nextStep: "Abrir Explica",
        phase: 3,
        signal: null,
        date: null,
        activity: {
          day: "2026-09-10",
          timeZone: "Europe/Madrid",
          activeSeconds: 125,
        },
      },
      [],
    ),
  );
  assert.equal(saved.last?.note, "Repasar el ejemplo");
  assert.equal(saved.last?.summary?.activeSeconds, 125);
  assert.equal((await Effect.runPromise(repository.latestPending()))?.id, saved.last?.id);
  await Effect.runPromise(repository.resume("topic-a", saved.last!.id));
  assert.equal(await Effect.runPromise(repository.latestPending()), null);
  const recovered = await Effect.runPromise(
    Effect.service(DailyCloseRepository).pipe(
      Effect.provide(FileDailyCloseRepository.layer(directory)),
      Effect.provide(NodeServices.layer),
    ),
  );
  const state = await Effect.runPromise(recovered.get("topic-a"));
  assert.equal(state.last?.note, "Repasar el ejemplo");
  assert.equal(state.last?.summary?.activeSeconds, 125);
  assert.ok(state.last?.resumedAt);
});
