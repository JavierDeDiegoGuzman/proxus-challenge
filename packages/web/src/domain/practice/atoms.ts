import type { GeneratePracticeQuestionsInput, SubmitPracticeAnswerInput } from "@proxus/shared";
import { Effect } from "effect";
import * as Atom from "effect/unstable/reactivity/Atom";
import { ApiClient } from "../../api-client/client.ts";
import { apiRuntime } from "../../lib/runtime.ts";

export const practiceQuery = Atom.family((topicId: string) =>
  apiRuntime
    .atom(
      ApiClient.use((client) => client.practice.get({ params: { topicId } })).pipe(
        Effect.withSpan("practice.get", { kind: "client" }),
      ),
    )
    .pipe(Atom.keepAlive, Atom.withReactivity({ practice: [topicId] })),
);

export const generatePracticeQuestionsAction = apiRuntime.fn(
  ({
    topicId,
    input,
  }: {
    readonly topicId: string;
    readonly input: GeneratePracticeQuestionsInput;
  }) =>
    ApiClient.use((client) =>
      client.practice.generate({ params: { topicId }, payload: input }),
    ).pipe(Effect.withSpan("practice.generate", { kind: "client" })),
  { reactivityKeys: ["practice"] },
);

export const submitPracticeAnswerAction = apiRuntime.fn(
  ({ topicId, input }: { readonly topicId: string; readonly input: SubmitPracticeAnswerInput }) =>
    ApiClient.use((client) => client.practice.submit({ params: { topicId }, payload: input })).pipe(
      Effect.withSpan("practice.submit", { kind: "client" }),
    ),
  { reactivityKeys: ["practice"] },
);
