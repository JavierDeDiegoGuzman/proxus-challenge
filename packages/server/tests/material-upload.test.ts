import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import * as NodeServices from "@effect/platform-node/NodeServices";
import type { PdfMaterial, StudyTopic } from "@proxus/shared";
import { Effect, Layer } from "effect";
import { MaterialRepository } from "../src/domain/materials/material.ts";
import { MAX_PDF_BYTES } from "../src/domain/materials/upload.ts";
import {
  InvalidTopicInput,
  TopicPreparationService,
  TopicRepository,
} from "../src/domain/topics/topic.ts";
import { FileMaterialUploadService } from "../src/infra/materials/file-material-upload-service.ts";

const material = (id: string): PdfMaterial => ({
  id,
  title: id,
  fileName: `${id}.pdf`,
  uploadedAt: "2026-09-07T10:00:00.000Z",
  pageCount: 1,
});
const topic = (id: string): StudyTopic => ({
  schemaVersion: 1,
  revision: 1,
  id,
  title: id,
  createdAt: "2026-09-07T10:00:00.000Z",
  updatedAt: "2026-09-07T10:00:00.000Z",
  sources: [
    {
      materialId: id,
      title: id,
      fileName: `${id}.pdf`,
      uploadedAt: "2026-09-07T10:00:00.000Z",
      pages: [1],
    },
  ],
});

async function setup(t: test.TestContext, failFirst = false) {
  const root = await mkdtemp(join(tmpdir(), "proxus-upload-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  let prepares = 0;
  const materials = Layer.succeed(MaterialRepository)({
    list: () => Effect.succeed([]),
    get: (id: string) => Effect.succeed(material(id)),
    renderPages: () => Effect.die("unused"),
  });
  const topics = Layer.succeed(TopicRepository)({
    list: () => Effect.succeed([]),
    get: (id: string) => Effect.succeed(topic(id)),
    prepare: () => Effect.die("unused"),
  });
  const preparation = Layer.succeed(TopicPreparationService)({
    prepare: (input) => {
      prepares++;
      return failFirst && prepares === 1
        ? Effect.fail(new InvalidTopicInput({ message: "tema temporalmente no disponible" }))
        : Effect.succeed({ topic: topic(`topic-${input.materialId}`), created: true });
    },
  });
  const service = await Effect.runPromise(
    FileMaterialUploadService.make(join(root, "materials"), join(root, "records")).pipe(
      Effect.provide(Layer.mergeAll(NodeServices.layer, materials, topics, preparation)),
    ),
  );
  const source = join(root, "source.pdf");
  await writeFile(source, "%PDF-1.4\nsynthetic");
  return { root, source, service, prepares: () => prepares };
}

test("rechaza archivos que no son PDF y PDFs que superan el límite", async (t) => {
  const { root, service } = await setup(t);
  const invalid = join(root, "invalid.txt");
  await writeFile(invalid, "no es pdf");
  const bad = await Effect.runPromiseExit(
    service.upload({ requestId: "invalid", fileName: "invalid.txt", temporaryPath: invalid }),
  );
  assert.equal(bad._tag, "Failure");
  const oversized = join(root, "large.pdf");
  await writeFile(oversized, Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(MAX_PDF_BYTES)]));
  const large = await Effect.runPromiseExit(
    service.upload({ requestId: "large", fileName: "large.pdf", temporaryPath: oversized }),
  );
  assert.equal(large._tag, "Failure");
});

test("el mismo requestId reutiliza un único material y un único tema", async (t) => {
  const { root, source, service, prepares } = await setup(t);
  const input = { requestId: "same-request", fileName: "lesson.pdf", temporaryPath: source };
  const first = await Effect.runPromise(service.upload(input));
  const retry = await Effect.runPromise(service.upload(input));
  assert.equal(first.topic?.id, retry.topic?.id);
  assert.equal(prepares(), 1);
  assert.equal(
    (await readFile(join(root, "records", "same-request.json"), "utf8")).includes("topic-lesson"),
    true,
  );
});

test("si el archivo se guarda pero falla el tema, reintenta la preparación sin duplicar el PDF", async (t) => {
  const { root, source, service, prepares } = await setup(t, true);
  const input = { requestId: "recover-topic", fileName: "recover.pdf", temporaryPath: source };
  const failed = await Effect.runPromiseExit(service.upload(input));
  assert.equal(failed._tag, "Failure");
  assert.equal(
    (await readFile(join(root, "materials", "recover.pdf"), "utf8")).startsWith("%PDF-"),
    true,
  );
  const recovered = await Effect.runPromise(service.upload(input));
  assert.equal(recovered.status, "ready");
  assert.equal(prepares(), 2);
});
