import type { MaterialUploadOutcome } from "@proxus/shared";
import { Effect, FileSystem, Layer, Path, Semaphore } from "effect";
import { MaterialRepository } from "../../domain/materials/material.ts";
import {
  InvalidMaterialUpload,
  MaterialUploadConflict,
  MaterialUploadService,
  MaterialUploadStorageError,
  MAX_PDF_BYTES,
} from "../../domain/materials/upload.ts";
import { TopicPreparationService, TopicRepository } from "../../domain/topics/topic.ts";

interface UploadRecord {
  readonly requestId: string;
  readonly fileName: string;
  readonly materialId: string;
  readonly pageCount: number;
  readonly topicId?: string;
}

const json = (record: UploadRecord) => JSON.stringify(record, null, 2);

export const FileMaterialUploadService = {
  make: (
    materialsDirectory: string,
    recordsDirectory: string,
  ): Effect.Effect<
    MaterialUploadService,
    never,
    | FileSystem.FileSystem
    | Path.Path
    | MaterialRepository
    | TopicPreparationService
    | TopicRepository
  > =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const materials = yield* MaterialRepository;
      const preparation = yield* TopicPreparationService;
      const topics = yield* TopicRepository;
      const locks = new Map<string, Semaphore.Semaphore>();
      const lockFor = (key: string) =>
        locks.get(key) ??
        (() => {
          const lock = Semaphore.makeUnsafe(1);
          locks.set(key, lock);
          return lock;
        })();
      const storage = (reason: unknown) => new MaterialUploadStorageError({ reason });
      const recordPath = (requestId: string) =>
        path.join(recordsDirectory, `${encodeURIComponent(requestId)}.json`);
      const validName = (value: string) => {
        const name = path.basename(value).normalize("NFC");
        if (/[\u0000-\u001F<>:"/\\|?*]/.test(name)) throw new Error("Nombre de archivo no válido.");
        if (!name.toLowerCase().endsWith(".pdf") || name === ".pdf")
          throw new Error("Selecciona un archivo PDF con nombre válido.");
        return name;
      };
      const readRecord = (requestId: string) =>
        Effect.gen(function* () {
          const target = recordPath(requestId);
          if (!(yield* fs.exists(target).pipe(Effect.mapError(storage)))) return undefined;
          const text = yield* fs.readFileString(target).pipe(Effect.mapError(storage));
          return yield* Effect.try({ try: () => JSON.parse(text) as UploadRecord, catch: storage });
        });
      const writeRecord = (record: UploadRecord) =>
        Effect.gen(function* () {
          yield* fs
            .makeDirectory(recordsDirectory, { recursive: true })
            .pipe(Effect.mapError(storage));
          const temporary = path.join(
            recordsDirectory,
            `.${encodeURIComponent(record.requestId)}.${crypto.randomUUID()}.tmp`,
          );
          yield* fs
            .writeFileString(temporary, `${json(record)}\n`)
            .pipe(
              Effect.andThen(fs.rename(temporary, recordPath(record.requestId))),
              Effect.mapError(storage),
              Effect.ensuring(fs.remove(temporary, { force: true }).pipe(Effect.ignore)),
            );
        });
      const finish = (
        record: UploadRecord,
      ): Effect.Effect<
        MaterialUploadOutcome,
        InvalidMaterialUpload | MaterialUploadConflict | MaterialUploadStorageError
      > =>
        Effect.gen(function* () {
          const material = yield* materials
            .get(record.materialId)
            .pipe(Effect.mapError((reason) => new MaterialUploadStorageError({ reason })));
          const topic =
            record.topicId === undefined
              ? (yield* preparation
                  .prepare({
                    requestId: `upload:${record.requestId}`,
                    title: material.title,
                    materialId: material.id,
                    pages: Array.from({ length: material.pageCount }, (_, index) => index + 1) as [
                      number,
                      ...number[],
                    ],
                  })
                  .pipe(Effect.mapError((reason) => new MaterialUploadStorageError({ reason }))))
                  .topic
              : yield* topics
                  .get(record.topicId)
                  .pipe(Effect.mapError((reason) => new MaterialUploadStorageError({ reason })));
          if (record.topicId === undefined) yield* writeRecord({ ...record, topicId: topic.id });
          return {
            requestId: record.requestId,
            fileName: record.fileName,
            status: "ready",
            material,
            topic,
            message: "Listo",
          };
        });
      return {
        upload: (request) =>
          Effect.gen(function* () {
            if (request.requestId.trim().length === 0)
              return yield* new InvalidMaterialUpload({
                message: "Falta el identificador de la subida.",
              });
            const fileName = yield* Effect.try({
              try: () => validName(request.fileName),
              catch: () =>
                new InvalidMaterialUpload({
                  message: "Selecciona un archivo PDF con nombre válido.",
                }),
            });
            return yield* lockFor(fileName).withPermit(
              Effect.gen(function* () {
                const existing = yield* readRecord(request.requestId);
                if (existing !== undefined) {
                  if (existing.fileName !== fileName)
                    return yield* new MaterialUploadConflict({
                      message: "Este reintento no corresponde al archivo original.",
                    });
                  return yield* finish(existing);
                }
                const stat = yield* fs.stat(request.temporaryPath).pipe(Effect.mapError(storage));
                if (stat.size > MAX_PDF_BYTES)
                  return yield* new InvalidMaterialUpload({
                    message: `El PDF supera el límite de ${MAX_PDF_BYTES / 1024 / 1024} MB.`,
                  });
                const header = yield* fs
                  .readFile(request.temporaryPath)
                  .pipe(Effect.mapError(storage));
                if (new TextDecoder("ascii").decode(header.slice(0, 5)) !== "%PDF-")
                  return yield* new InvalidMaterialUpload({
                    message: "El archivo no parece un PDF válido.",
                  });
                const destination = path.join(materialsDirectory, fileName);
                if (yield* fs.exists(destination).pipe(Effect.mapError(storage)))
                  return yield* new MaterialUploadConflict({
                    message: "Ya existe un PDF con ese nombre. Renómbralo antes de subirlo.",
                  });
                yield* fs
                  .makeDirectory(materialsDirectory, { recursive: true })
                  .pipe(Effect.mapError(storage));
                const temporary = path.join(
                  materialsDirectory,
                  `.${fileName}.${crypto.randomUUID()}.tmp`,
                );
                yield* fs
                  .copyFile(request.temporaryPath, temporary)
                  .pipe(
                    Effect.andThen(fs.rename(temporary, destination)),
                    Effect.mapError(storage),
                    Effect.ensuring(fs.remove(temporary, { force: true }).pipe(Effect.ignore)),
                  );
                const material = yield* materials.get(fileName.slice(0, -4)).pipe(
                  Effect.mapError(
                    (reason) =>
                      new InvalidMaterialUpload({
                        message: `No se ha podido leer el PDF: ${String(reason)}`,
                      }),
                  ),
                );
                const record: UploadRecord = {
                  requestId: request.requestId,
                  fileName,
                  materialId: material.id,
                  pageCount: material.pageCount,
                };
                yield* writeRecord(record);
                return yield* finish(record);
              }),
            );
          }),
      };
    }),
  layer: (materialsDirectory: string, recordsDirectory: string) =>
    Layer.effect(MaterialUploadService)(
      FileMaterialUploadService.make(materialsDirectory, recordsDirectory),
    ),
};
