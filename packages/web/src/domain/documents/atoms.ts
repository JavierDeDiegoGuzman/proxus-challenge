import { DocumentExtractionError } from "@proxus/shared";
import { Effect, Schema } from "effect";
import { ApiClient } from "../../api-client/client.ts";
import { apiRuntime } from "../../lib/runtime.ts";

const isDocumentExtractionError = Schema.is(DocumentExtractionError);

/** Converts typed backend rejections into safe messages for the upload dialog. */
function documentUploadError(cause: unknown): Error {
  return new Error(
    isDocumentExtractionError(cause)
      ? cause.message
      : "The PDF could not be processed. Please try again."
  );
}

export const extractDocumentAction = apiRuntime.fn(
  (file: File) => {
    const payload = new FormData();
    payload.append("file", file);

    return ApiClient.use((client) =>
      client.documents.extract({ payload })
    ).pipe(
      Effect.mapError(documentUploadError),
      Effect.withSpan("documents.extract", { kind: "client" })
    );
  },
  { concurrent: false }
);
