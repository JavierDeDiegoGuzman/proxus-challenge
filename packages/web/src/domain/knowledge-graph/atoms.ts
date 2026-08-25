import { Effect } from "effect";
import { ApiClient } from "../../api-client/client.ts";
import { apiRuntime } from "../../lib/runtime.ts";

export const getKnowledgeGraphStatusAction = apiRuntime.fn(
  (contentHash: string) => ApiClient.use((client) =>
    client.documents.getKnowledgeGraph({ params: { contentHash } })
  ).pipe(Effect.withSpan("documents.getKnowledgeGraph", { kind: "client" }))
);

export const retryKnowledgeGraphAction = apiRuntime.fn(
  (contentHash: string) => ApiClient.use((client) =>
    client.documents.retryKnowledgeGraph({ params: { contentHash } })
  ).pipe(Effect.withSpan("documents.retryKnowledgeGraph", { kind: "client" }))
);
