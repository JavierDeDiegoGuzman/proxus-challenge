import type { SendExplainMessageInput, StartExplainInput } from "@proxus/shared";
import { Effect } from "effect";
import * as Atom from "effect/unstable/reactivity/Atom";
import { ApiClient } from "../../api-client/client.ts";
import { apiRuntime } from "../../lib/runtime.ts";

export const explainQuery = Atom.family((topicId: string) =>
  apiRuntime
    .atom(
      ApiClient.use((client) => client.explain.get({ params: { topicId } })).pipe(
        Effect.withSpan("explain.get", { kind: "client" }),
      ),
    )
    .pipe(Atom.keepAlive, Atom.withReactivity({ explain: [topicId] })),
);
export const startExplainAction = apiRuntime.fn(
  ({ topicId, input }: { readonly topicId: string; readonly input: StartExplainInput }) =>
    ApiClient.use((client) => client.explain.start({ params: { topicId }, payload: input })),
  { reactivityKeys: ["explain"] },
);
export const sendExplainMessageAction = apiRuntime.fn(
  ({
    topicId,
    sessionId,
    input,
  }: {
    readonly topicId: string;
    readonly sessionId: string;
    readonly input: SendExplainMessageInput;
  }) =>
    ApiClient.use((client) =>
      client.explain.send({ params: { topicId, sessionId }, payload: input }),
    ),
  { reactivityKeys: ["explain"] },
);
