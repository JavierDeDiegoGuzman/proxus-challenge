import { Context, Data, Effect } from "effect";

export class MaterialDeletionError extends Data.TaggedError("MaterialDeletionError")<{
  readonly reason: unknown;
}> {}

export interface MaterialDeletionService {
  readonly remove: (
    materialId: string,
  ) => Effect.Effect<
    { readonly materialId: string; readonly topicIds: readonly string[] },
    MaterialDeletionError | unknown
  >;
}

export const MaterialDeletionService = Context.Service<MaterialDeletionService>(
  "@proxus/server/materials/MaterialDeletionService",
);
