import type { PrepareTopicInput } from "@proxus/shared";
import { Effect } from "effect";
import * as Atom from "effect/unstable/reactivity/Atom";
import { ApiClient } from "../../api-client/client.ts";
import { apiRuntime } from "../../lib/runtime.ts";

export const topicsQuery = apiRuntime
  .atom(
    ApiClient.use((client) => client.topics.list()).pipe(
      Effect.withSpan("topics.list", { kind: "client" }),
    ),
  )
  .pipe(Atom.keepAlive, Atom.withReactivity(["topics"]));

export const topicQuery = Atom.family((id: string) =>
  apiRuntime
    .atom(
      ApiClient.use((client) => client.topics.get({ params: { id } })).pipe(
        Effect.withSpan("topics.get", { kind: "client" }),
      ),
    )
    .pipe(Atom.keepAlive, Atom.withReactivity({ topics: [id] })),
);

export const prepareTopicAction = apiRuntime.fn(
  (input: PrepareTopicInput) =>
    ApiClient.use((client) => client.topics.prepare({ payload: input })).pipe(
      Effect.withSpan("topics.prepare", { kind: "client" }),
    ),
  { reactivityKeys: ["topics"] },
);
