import { Effect } from "effect";
import * as Atom from "effect/unstable/reactivity/Atom";
import { ApiClient } from "../../api-client/client.ts";
import { apiRuntime } from "../../lib/runtime.ts";

export const materialsQuery = apiRuntime
  .atom(
    ApiClient.use((client) =>
      client.materials.list()
    ).pipe(Effect.withSpan("materials.list", { kind: "client" }))
  )
  .pipe(Atom.keepAlive, Atom.withReactivity(["materials"]));

export const materialDirectoriesQuery = apiRuntime
  .atom(
    ApiClient.use((client) =>
      client.materials.listDirectories()
    ).pipe(Effect.withSpan("materials.listDirectories", { kind: "client" }))
  )
  .pipe(Atom.keepAlive, Atom.withReactivity(["materials"]));

export const renameMaterialAction = apiRuntime.fn(
  (input: { id: string; title: string }) =>
    ApiClient.use((client) =>
      client.materials.rename({ params: { id: input.id }, payload: { title: input.title } })
    ).pipe(Effect.withSpan("materials.rename", { kind: "client" })),
  { reactivityKeys: ["materials"] }
);

export const deleteMaterialAction = apiRuntime.fn(
  (id: string) =>
    ApiClient.use((client) =>
      client.materials.delete({ params: { id } })
    ).pipe(Effect.withSpan("materials.delete", { kind: "client" })),
  { reactivityKeys: ["materials"] }
);

export const createDirectoryAction = apiRuntime.fn(
  (path: string) =>
    ApiClient.use((client) =>
      client.materials.createDirectory({ payload: { path } })
    ).pipe(Effect.withSpan("materials.createDirectory", { kind: "client" })),
  { reactivityKeys: ["materials"] }
);

export const moveMaterialAction = apiRuntime.fn(
  (input: { id: string; directory: string }) =>
    ApiClient.use((client) =>
      client.materials.move({ params: { id: input.id }, payload: { directory: input.directory } })
    ).pipe(Effect.withSpan("materials.move", { kind: "client" })),
  { reactivityKeys: ["materials"] }
);
