import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import * as NodeServices from "@effect/platform-node/NodeServices";
import type { StudyTopic } from "@proxus/shared";
import { Effect, Layer } from "effect";
import { MaterialRepository, type PdfMaterial } from "../src/domain/materials/material.ts";
import { TopicRepository } from "../src/domain/topics/topic.ts";
import { FileMaterialDeletionService } from "../src/infra/materials/file-material-deletion-service.ts";

const material = (id: string): PdfMaterial => ({
  id,
  title: id,
  fileName: `${id}.pdf`,
  pageCount: 1,
  uploadedAt: "2026-09-10T00:00:00.000Z",
});
const topic = (id: string, materialId: string): StudyTopic => ({
  schemaVersion: 1,
  revision: 1,
  id,
  title: id,
  createdAt: "2026-09-10T00:00:00.000Z",
  updatedAt: "2026-09-10T00:00:00.000Z",
  sources: [
    {
      materialId,
      title: materialId,
      fileName: `${materialId}.pdf`,
      uploadedAt: "2026-09-10T00:00:00.000Z",
      pages: [1],
    },
  ],
});

test("eliminar un material borra solo sus temas y estudio asociado", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "proxus-delete-material-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directories = Object.fromEntries(
    ["study", "recall", "practice", "explain", "daily-close", "uploads", "pdfs"].map((name) => [
      name,
      join(root, name),
    ]),
  ) as Record<string, string>;
  await Promise.all(
    Object.values(directories).map((directory) => mkdir(directory, { recursive: true })),
  );
  await writeFile(join(directories.pdfs, "first.pdf"), "first");
  await writeFile(join(directories.pdfs, "second.pdf"), "second");
  for (const directory of [
    directories.study,
    directories.recall,
    directories.practice,
    directories.explain,
    directories["daily-close"],
  ]) {
    await writeFile(join(directory, "topic-first.json"), "first");
    await writeFile(join(directory, "topic-second.json"), "second");
  }
  await writeFile(join(directories.uploads, "first.json"), JSON.stringify({ materialId: "first" }));
  await writeFile(
    join(directories.uploads, "second.json"),
    JSON.stringify({ materialId: "second" }),
  );

  const records = new Map([
    ["first", material("first")],
    ["second", material("second")],
  ]);
  const topics = new Map([
    ["topic-first", topic("topic-first", "first")],
    ["topic-second", topic("topic-second", "second")],
  ]);
  const materialRepo = MaterialRepository.of({
    list: () => Effect.succeed([...records.values()]),
    get: (id) =>
      records.has(id) ? Effect.succeed(records.get(id)!) : Effect.die("missing material"),
    remove: (id) =>
      Effect.gen(function* () {
        const value = records.get(id);
        if (value === undefined) return yield* Effect.die("missing material");
        records.delete(id);
        yield* Effect.tryPromise(() => rm(join(directories.pdfs, value.fileName)));
        return value;
      }),
    renderPages: () => Effect.die("unused"),
  });
  const topicRepo = TopicRepository.of({
    prepare: () => Effect.die("unused"),
    get: (id) => (topics.has(id) ? Effect.succeed(topics.get(id)!) : Effect.die("missing topic")),
    list: () => Effect.succeed([...topics.values()]),
    remove: (id) =>
      Effect.sync(() => {
        topics.delete(id);
      }),
  });
  const service = await Effect.runPromise(
    FileMaterialDeletionService.make({
      study: directories.study,
      recall: directories.recall,
      practice: directories.practice,
      explain: directories.explain,
      dailyClose: directories["daily-close"],
      uploads: directories.uploads,
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(MaterialRepository)(materialRepo),
          Layer.succeed(TopicRepository)(topicRepo),
        ),
      ),
      Effect.provide(NodeServices.layer),
    ),
  );

  const result = await Effect.runPromise(service.remove("first"));
  assert.deepEqual(result.topicIds, ["topic-first"]);
  assert.equal(records.has("first"), false);
  assert.equal(records.has("second"), true);
  assert.equal(topics.has("topic-first"), false);
  assert.equal(topics.has("topic-second"), true);
  await assert.rejects(readFile(join(directories.pdfs, "first.pdf")));
  assert.equal(await readFile(join(directories.pdfs, "second.pdf"), "utf8"), "second");
  for (const directory of [
    directories.study,
    directories.recall,
    directories.practice,
    directories.explain,
    directories["daily-close"],
  ]) {
    await assert.rejects(readFile(join(directory, "topic-first.json")));
    assert.equal(await readFile(join(directory, "topic-second.json"), "utf8"), "second");
  }
  await assert.rejects(readFile(join(directories.uploads, "first.json")));
  assert.ok(await readFile(join(directories.uploads, "second.json"), "utf8"));
});
