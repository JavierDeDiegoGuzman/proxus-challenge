import type { MaterialUploadOutcome } from "@proxus/shared";
import { Context, Data, Effect } from "effect";

export const MAX_PDF_BYTES = 15 * 1024 * 1024;
export const MAX_PDFS_PER_UPLOAD = 5;

export class InvalidMaterialUpload extends Data.TaggedError("InvalidMaterialUpload")<{
  readonly message: string;
}> {}
export class MaterialUploadConflict extends Data.TaggedError("MaterialUploadConflict")<{
  readonly message: string;
}> {}
export class MaterialUploadStorageError extends Data.TaggedError("MaterialUploadStorageError")<{
  readonly reason: unknown;
}> {}

export interface MaterialUploadRequest {
  readonly requestId: string;
  readonly fileName: string;
  readonly temporaryPath: string;
}

export interface MaterialUploadService {
  readonly upload: (
    request: MaterialUploadRequest,
  ) => Effect.Effect<
    MaterialUploadOutcome,
    InvalidMaterialUpload | MaterialUploadConflict | MaterialUploadStorageError
  >;
}

export const MaterialUploadService = Context.Service<MaterialUploadService>(
  "@proxus/server/materials/MaterialUploadService",
);
