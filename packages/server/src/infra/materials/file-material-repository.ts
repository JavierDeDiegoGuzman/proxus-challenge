import { Buffer } from "node:buffer";
import { MAX_PDF_UPLOAD_SIZE } from "@proxus/shared";
import { Effect, FileSystem, Layer, Option, Path } from "effect";
import {
  InvalidMaterialInput,
  MaterialNotFound,
  MaterialRepository,
  MaterialRepositoryError,
  type MaterialPageImages,
  type MaterialRepository as MaterialRepositoryType,
  type PdfMaterial,
  type UploadPdfMaterialInput
} from "../../domain/materials/material.ts";
import { PdfService } from "../../domain/materials/pdf-service.ts";

interface PdfFile {
  readonly material: PdfMaterial;
  readonly path: string;
}

const hasPdfSignature = (bytes: Uint8Array): boolean =>
  bytes.length >= 5 &&
  bytes[0] === 0x25 &&
  bytes[1] === 0x50 &&
  bytes[2] === 0x44 &&
  bytes[3] === 0x46 &&
  bytes[4] === 0x2d;

const materialIdFromFileName = (fileName: string): string =>
  fileName
    .replace(/\.pdf$/i, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const FileMaterialRepository = {
  make: (
    directory: string
  ): Effect.Effect<
    MaterialRepositoryType,
    never,
    FileSystem.FileSystem | Path.Path | PdfService
  > =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const pdf = yield* PdfService;

      const mapError = (reason: unknown) =>
        new MaterialRepositoryError({ reason });

      const pdfPath = (fileName: string) =>
        path.join(directory, fileName);

      const listFiles = (): Effect.Effect<
        readonly PdfFile[],
        MaterialRepositoryError
      > =>
        Effect.gen(function* () {
          yield* fs
            .makeDirectory(directory, { recursive: true })
            .pipe(Effect.mapError(mapError));

          const entries = yield* fs
            .readDirectory(directory)
            .pipe(Effect.mapError(mapError));

          return yield* Effect.forEach(
            entries
              .filter(
                (entry) =>
                  path.extname(entry).toLowerCase() === ".pdf"
              )
              .sort(),
            (
              fileName
            ): Effect.Effect<PdfFile, MaterialRepositoryError> =>
              Effect.gen(function* () {
                const fullPath = pdfPath(fileName);

                const stat = yield* fs
                  .stat(fullPath)
                  .pipe(Effect.mapError(mapError));

                const material: PdfMaterial = {
                  id: path.basename(fileName, ".pdf"),
                  title: path.basename(fileName, ".pdf"),
                  fileName,
                  pageCount: yield* pdf
                    .pageCount(fullPath)
                    .pipe(Effect.mapError(mapError)),
                  uploadedAt: Option.getOrElse(
                    stat.mtime,
                    () => new Date(0)
                  ).toISOString()
                };

                return {
                  material,
                  path: fullPath
                };
              }),
            { concurrency: 1 }
          );
        });

      const getFile = (
        id: string
      ): Effect.Effect<
        PdfFile,
        MaterialNotFound | MaterialRepositoryError
      > =>
        Effect.gen(function* () {
          const files = yield* listFiles();

          const found = files.find(
            (file) => file.material.id === id
          );

          if (found === undefined) {
            return yield* new MaterialNotFound({
              materialId: id
            });
          }

          return found;
        });

      const list = () =>
        listFiles().pipe(
          Effect.map((files) =>
            files.map((file) => file.material)
          )
        );

      const get = (id: string) =>
        getFile(id).pipe(
          Effect.map((file) => file.material)
        );
      const remove = (
        id: string
      ): Effect.Effect<
        PdfMaterial,
        MaterialNotFound | MaterialRepositoryError
      > =>
        Effect.gen(function* () {
          const file = yield* getFile(id);

          yield* fs
            .remove(file.path)
            .pipe(Effect.mapError(mapError));

          return file.material;
        });

      const upload = (
        input: UploadPdfMaterialInput
      ): Effect.Effect<
        PdfMaterial,
        InvalidMaterialInput | MaterialRepositoryError
      > =>
        Effect.gen(function* () {
          const originalFileName = input.fileName.trim();

          if (
            input.mediaType !== "application/pdf" ||
            !originalFileName.toLowerCase().endsWith(".pdf")
          ) {
            return yield* new InvalidMaterialInput({
              reason: "Only PDF files are supported."
            });
          }

          const normalizedBase64 =
            input.contentBase64.replace(/\s/g, "");

          const bytes = Buffer.from(
            normalizedBase64,
            "base64"
          );

          if (bytes.byteLength === 0) {
            return yield* new InvalidMaterialInput({
              reason: "The PDF is empty."
            });
          }

          if (bytes.byteLength > MAX_PDF_UPLOAD_SIZE) {
            return yield* new InvalidMaterialInput({
              reason:
                "The PDF exceeds the maximum size of 10 MB."
            });
          }

          if (!hasPdfSignature(bytes)) {
            return yield* new InvalidMaterialInput({
              reason:
                "The uploaded file is not a valid PDF."
            });
          }

          const id =
            materialIdFromFileName(originalFileName);

          if (id.length === 0) {
            return yield* new InvalidMaterialInput({
              reason: "The PDF file name is not valid."
            });
          }

          yield* fs
            .makeDirectory(directory, { recursive: true })
            .pipe(Effect.mapError(mapError));

          const fileName = `${id}.pdf`;
          const fullPath = pdfPath(fileName);

          const alreadyExists = yield* fs
            .exists(fullPath)
            .pipe(Effect.mapError(mapError));

          if (alreadyExists) {
            return yield* new InvalidMaterialInput({
              reason:
                "A PDF with this name already exists."
            });
          }

          yield* fs
            .writeFile(fullPath, bytes)
            .pipe(Effect.mapError(mapError));

          const pageCount = yield* pdf
            .pageCount(fullPath)
            .pipe(
              Effect.catch(() =>
                fs.remove(fullPath, { force: true }).pipe(
                  Effect.catch(() => Effect.void),
                  Effect.flatMap(() =>
                    Effect.fail(
                      new InvalidMaterialInput({
                        reason:
                          "The file could not be read as a valid PDF."
                      })
                    )
                  )
                )
              )
            );

          return {
            id,
            title: id,
            fileName,
            pageCount,
            uploadedAt: new Date().toISOString()
          };
        });

      const renderPages = (
        id: string,
        pages: readonly number[]
      ): Effect.Effect<
        MaterialPageImages,
        MaterialNotFound | MaterialRepositoryError
      > =>
        Effect.gen(function* () {
          const file = yield* getFile(id);

          const invalidPage = pages.find(
            (page) =>
              page < 1 ||
              page > file.material.pageCount
          );

          if (invalidPage !== undefined) {
            return yield* new MaterialRepositoryError({
              reason: `Page ${invalidPage} is outside 1-${file.material.pageCount} for material ${id}`
            });
          }

          const images = yield* Effect.forEach(
            pages,
            (page) =>
              pdf
                .renderPage({
                  path: file.path,
                  page
                })
                .pipe(Effect.mapError(mapError)),
            { concurrency: 1 }
          );

          return {
            type: "material-page-images" as const,
            material: file.material,
            pages: images
          };
        });

      return {
        list,
        get,
        upload,
        remove,
        renderPages
      };
    }),

  layer: (directory: string) =>
    Layer.effect(MaterialRepository)(
      FileMaterialRepository.make(directory)
    )
};
