import type { GenerateStudyInput, SubmitStudyAnswerInput } from "@proxus/shared";
import { Effect } from "effect";
import * as Atom from "effect/unstable/reactivity/Atom";
import { ApiClient } from "../../api-client/client.ts";
import { apiRuntime } from "../../lib/runtime.ts";

export const studyQuery = Atom.family((topicId: string) =>
  apiRuntime
    .atom(
      ApiClient.use((client) => client.study.get({ params: { topicId } })).pipe(
        Effect.withSpan("study.get", { kind: "client" }),
      ),
    )
    .pipe(Atom.keepAlive, Atom.withReactivity({ study: [topicId] })),
);

export const generateStudyAction = apiRuntime.fn(
  ({ topicId, input }: { readonly topicId: string; readonly input: GenerateStudyInput }) =>
    ApiClient.use((client) => client.study.generate({ params: { topicId }, payload: input })).pipe(
      Effect.withSpan("study.generate", { kind: "client" }),
    ),
  { reactivityKeys: ["study"] },
);

export const submitStudyAnswerAction = apiRuntime.fn(
  ({ topicId, input }: { readonly topicId: string; readonly input: SubmitStudyAnswerInput }) =>
    ApiClient.use((client) => client.study.submit({ params: { topicId }, payload: input })).pipe(
      Effect.withSpan("study.submit", { kind: "client" }),
    ),
  { reactivityKeys: ["study"] },
);
