import type {
  UploadPdfMaterialRequest
} from "@proxus/shared";
import { Effect } from "effect";
import * as Atom from "effect/unstable/reactivity/Atom";
import { ApiClient } from "../../api-client/client.ts";
import { apiRuntime } from "../../lib/runtime.ts";

export const materialsQuery = apiRuntime
  .atom(
    ApiClient.use((client) =>
      client.materials.list()
    ).pipe(
      Effect.withSpan("materials.list", {
        kind: "client"
      })
    )
  )
  .pipe(
    Atom.keepAlive,
    Atom.withReactivity(["materials"])
  );

export const uploadMaterialAction = apiRuntime.fn(
  (input: UploadPdfMaterialRequest) =>
    ApiClient.use((client) =>
      client.materials.upload({
        payload: input
      })
    ).pipe(
      Effect.withSpan("materials.upload", {
        kind: "client"
      })
    ),
  {
    reactivityKeys: ["materials"]
  }
);

export const removeMaterialAction = apiRuntime.fn(
  (id: string) =>
    ApiClient.use((client) =>
      client.materials.remove({
        params: { id }
      })
    ).pipe(
      Effect.withSpan("materials.remove", {
        kind: "client"
      })
    ),
  {
    reactivityKeys: ["materials"]
  }
);