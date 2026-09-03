import { Effect, FileSystem, Layer, Option, Path, Stream } from "effect";
import {
  DirectoryAlreadyExists,
  MaterialNotFound,
  MaterialRepository,
  MaterialRepositoryError,
  type MaterialDirectory,
  type MaterialPageImages,
  type MaterialRepository as MaterialRepositoryType,
  type PageImage,
  type PdfMaterial
} from "../../domain/materials/material.ts";
import { PdfService } from "../../domain/materials/pdf-service.ts";

interface PdfFile {
  readonly material: PdfMaterial;
  readonly path: string;
}

export const FileMaterialRepository = {
  make: (directory: string): Effect.Effect<MaterialRepositoryType, never, FileSystem.FileSystem | Path.Path | PdfService> => Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const pdf = yield* PdfService;
    const mapError = (reason: unknown) => new MaterialRepositoryError({ reason });

    const scanDirectory = (baseDir: string, relativePath: string): Effect.Effect<readonly PdfFile[], MaterialRepositoryError> => Effect.gen(function* () {
      yield* fs.makeDirectory(baseDir, { recursive: true }).pipe(
        Effect.mapError(mapError)
      );

      const entries = yield* fs.readDirectory(baseDir).pipe(
        Effect.mapError(mapError)
      );

      const pdfFiles = yield* Effect.forEach(
        entries.filter((entry) => path.extname(entry).toLowerCase() === ".pdf").sort(),
        (fileName): Effect.Effect<PdfFile, MaterialRepositoryError> => Effect.gen(function* () {
          const fullPath = path.join(baseDir, fileName);
          const stat = yield* fs.stat(fullPath).pipe(
            Effect.mapError(mapError)
          );
          const baseName = path.basename(fileName, ".pdf");
          const material: PdfMaterial = {
            id: relativePath === "" ? baseName : `${relativePath}/${baseName}`,
            title: baseName,
            fileName,
            pageCount: yield* pdf.pageCount(fullPath).pipe(Effect.mapError(mapError)),
            uploadedAt: Option.getOrElse(stat.mtime, () => new Date(0)).toISOString(),
            directory: relativePath
          };
          return { material, path: fullPath };
        }),
        { concurrency: 1 }
      );

      const subDirs = yield* Effect.forEach(
        entries.filter((entry) => !entry.includes(".")),
        (subDirName): Effect.Effect<readonly PdfFile[], MaterialRepositoryError> => {
          const subDirPath = path.join(baseDir, subDirName);
          const subDirRelativePath = relativePath === "" ? subDirName : `${relativePath}/${subDirName}`;
          return scanDirectory(subDirPath, subDirRelativePath);
        },
        { concurrency: 1 }
      );

      return [...pdfFiles, ...subDirs.flat()];
    });

    const listFiles = (): Effect.Effect<readonly PdfFile[], MaterialRepositoryError> =>
      scanDirectory(directory, "");

    const getFile = (id: string): Effect.Effect<PdfFile, MaterialNotFound | MaterialRepositoryError> => Effect.gen(function* () {
      const files = yield* listFiles();
      const found = files.find((file) => file.material.id === id);
      if (found === undefined) {
        return yield* new MaterialNotFound({ materialId: id });
      }
      return found;
    });

    const list = () => listFiles().pipe(
      Effect.map((files) => files.map((file) => file.material))
    );

    const get = (id: string) => getFile(id).pipe(
      Effect.map((file) => file.material)
    );

    const renderPages = (
      id: string,
      pages: readonly number[]
    ): Effect.Effect<MaterialPageImages, MaterialNotFound | MaterialRepositoryError> => Effect.gen(function* () {
      const file = yield* getFile(id);
      const invalidPage = pages.find((page) => page < 1 || page > file.material.pageCount);
      if (invalidPage !== undefined) {
        return yield* new MaterialRepositoryError({
          reason: `Page ${invalidPage} is outside 1-${file.material.pageCount} for material ${id}`
        });
      }

      const images = yield* Effect.forEach(pages, (page) => pdf.renderPage({ path: file.path, page }).pipe(
        Effect.mapError(mapError)
      ), { concurrency: 1 });

      return {
        type: "material-page-images" as const,
        material: file.material,
        pages: images
      };
    });

    const streamPages = (id: string): Stream.Stream<PageImage, MaterialNotFound | MaterialRepositoryError> =>
      Stream.unwrap(
        getFile(id).pipe(
          Effect.map((file) =>
            Stream.fromIterable(
              Array.from({ length: file.material.pageCount }, (_, index) => index + 1)
            ).pipe(
              Stream.mapEffect(
                (page) => pdf.renderPage({ path: file.path, page }).pipe(
                  Effect.mapError(mapError)
                ),
                { concurrency: 1 }
              )
            )
          )
        )
      );

    const assertSafePath = (targetPath: string): Effect.Effect<void, MaterialRepositoryError> => Effect.sync(() => {
      const resolved = path.resolve(targetPath);
      const resolvedBase = path.resolve(directory);
      if (!resolved.startsWith(resolvedBase + path.sep) && resolved !== resolvedBase) {
        throw new Error(`Path traversal detected: ${targetPath} escapes base directory`);
      }
    }).pipe(
      Effect.mapError((reason) => new MaterialRepositoryError({ reason }))
    );

    const sanitizeFileName = (fileName: string): Effect.Effect<string, MaterialRepositoryError> => Effect.gen(function* () {
      const baseName = path.basename(fileName);
      if (baseName !== fileName || baseName.includes("..") || baseName.startsWith(".")) {
        return yield* new MaterialRepositoryError({
          reason: `Invalid file name: ${fileName}`
        });
      }
      if (!baseName.toLowerCase().endsWith(".pdf")) {
        return yield* new MaterialRepositoryError({
          reason: `Only PDF files are allowed, got: ${fileName}`
        });
      }
      return baseName;
    });

    const upload = (
      fileName: string,
      content: Uint8Array,
      dir: string
    ): Effect.Effect<PdfMaterial, MaterialRepositoryError> => Effect.gen(function* () {
      const safeName = yield* sanitizeFileName(fileName);
      const targetDir = dir === "" ? directory : path.join(directory, dir);
      yield* assertSafePath(targetDir);
      yield* fs.makeDirectory(targetDir, { recursive: true }).pipe(
        Effect.mapError(mapError)
      );

      const fullPath = path.join(targetDir, safeName);
      yield* assertSafePath(fullPath);
      yield* fs.writeFile(fullPath, content).pipe(
        Effect.mapError(mapError)
      );

      const baseName = path.basename(safeName, ".pdf");
      const pageCount = yield* pdf.pageCount(fullPath).pipe(Effect.mapError(mapError));

      return {
        id: dir === "" ? baseName : `${dir}/${baseName}`,
        title: baseName,
        fileName: safeName,
        pageCount,
        uploadedAt: new Date().toISOString(),
        directory: dir
      };
    });

    const rename = (
      id: string,
      title: string
    ): Effect.Effect<PdfMaterial, MaterialNotFound | MaterialRepositoryError> => Effect.gen(function* () {
      const file = yield* getFile(id);
      const oldPath = file.path;
      const newFileName = `${title}.pdf`;
      const dir = file.material.directory;
      const targetDir = dir === "" ? directory : path.join(directory, dir);
      const newPath = path.join(targetDir, newFileName);

      yield* fs.rename(oldPath, newPath).pipe(
        Effect.mapError(mapError)
      );

      return {
        ...file.material,
        id: dir === "" ? title : `${dir}/${title}`,
        title,
        fileName: newFileName
      };
    });

    const delete_ = (id: string): Effect.Effect<void, MaterialNotFound | MaterialRepositoryError> => Effect.gen(function* () {
      const file = yield* getFile(id);
      yield* fs.remove(file.path).pipe(
        Effect.mapError(mapError)
      );
    });

    const scanDirectories = (baseDir: string, relativePath: string): Effect.Effect<readonly MaterialDirectory[], MaterialRepositoryError> => Effect.gen(function* () {
      const exists = yield* fs.exists(baseDir).pipe(Effect.mapError(mapError));
      if (!exists) {
        return [] as readonly MaterialDirectory[];
      }

      const entries = yield* fs.readDirectory(baseDir).pipe(
        Effect.mapError(mapError)
      );

      const dirs: MaterialDirectory[] = [];
      for (const entry of entries) {
        const fullPath = path.join(baseDir, entry);
        const stat = yield* fs.stat(fullPath).pipe(Effect.mapError(mapError));
        if (stat.type === "Directory") {
          const dirRelativePath = relativePath === "" ? entry : `${relativePath}/${entry}`;
          dirs.push({ path: dirRelativePath, name: entry });
          const subDirs = yield* scanDirectories(fullPath, dirRelativePath);
          dirs.push(...subDirs);
        }
      }

      return dirs;
    });

    const listDirectories = (): Effect.Effect<readonly MaterialDirectory[], MaterialRepositoryError> =>
      scanDirectories(directory, "");

    const createDirectory = (dirPath: string): Effect.Effect<void, DirectoryAlreadyExists | MaterialRepositoryError> => Effect.gen(function* () {
      const fullPath = path.join(directory, dirPath);
      yield* assertSafePath(fullPath);
      const exists = yield* fs.exists(fullPath).pipe(Effect.mapError(mapError));
      if (exists) {
        return yield* new DirectoryAlreadyExists({ directory: dirPath });
      }
      yield* fs.makeDirectory(fullPath, { recursive: true }).pipe(
        Effect.mapError(mapError)
      );
    });

    const move = (
      id: string,
      targetDir: string
    ): Effect.Effect<PdfMaterial, MaterialNotFound | MaterialRepositoryError> => Effect.gen(function* () {
      const file = yield* getFile(id);
      const oldPath = file.path;
      const newDirPath = targetDir === "" ? directory : path.join(directory, targetDir);
      yield* assertSafePath(newDirPath);
      yield* fs.makeDirectory(newDirPath, { recursive: true }).pipe(
        Effect.mapError(mapError)
      );

      const newPath = path.join(newDirPath, file.material.fileName);
      yield* assertSafePath(newPath);
      yield* fs.rename(oldPath, newPath).pipe(
        Effect.mapError(mapError)
      );

      const baseName = path.basename(file.material.fileName, ".pdf");
      return {
        ...file.material,
        id: targetDir === "" ? baseName : `${targetDir}/${baseName}`,
        directory: targetDir
      };
    });

    const getPath = (id: string): Effect.Effect<string, MaterialNotFound | MaterialRepositoryError> => Effect.gen(function* () {
      const file = yield* getFile(id);
      return file.path;
    });

    return { list, get, renderPages, streamPages, upload, rename, delete: delete_, listDirectories, createDirectory, move, getPath };
  }),
  layer: (directory: string) => Layer.effect(MaterialRepository)(FileMaterialRepository.make(directory))
};
