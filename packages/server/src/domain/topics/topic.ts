import {
  PrepareTopicInput,
  StudyTopic,
  TopicSource,
  type PrepareTopicResponse,
} from "@proxus/shared";
import { Clock, Context, Data, Effect, Layer, Schema } from "effect";
import {
  MaterialRepository,
  type MaterialRepositoryError,
  type MaterialNotFound,
} from "../materials/material.ts";

export class TopicNotFound extends Data.TaggedError("TopicNotFound")<{
  readonly topicId: string;
}> {}

export class InvalidTopicInput extends Data.TaggedError("InvalidTopicInput")<{
  readonly message: string;
}> {}

export class TopicPreparationConflict extends Data.TaggedError("TopicPreparationConflict")<{
  readonly requestId: string;
}> {}

export class TopicRepositoryStorageError extends Data.TaggedError("TopicRepositoryStorageError")<{
  readonly reason: unknown;
}> {}

export class TopicRepositorySerializationError extends Data.TaggedError(
  "TopicRepositorySerializationError",
)<{
  readonly reason: unknown;
}> {}

export type TopicRepositoryError =
  | TopicNotFound
  | TopicPreparationConflict
  | TopicRepositoryStorageError
  | TopicRepositorySerializationError;

export interface PreparedTopicRequest {
  readonly requestId: string;
  readonly title: string;
  readonly source: TopicSource;
  readonly now: string;
}

export const StoredTopic = Schema.Struct({
  storageVersion: Schema.Literal(1),
  requestId: Schema.String,
  signature: Schema.String,
  topic: StudyTopic,
});
export type StoredTopic = typeof StoredTopic.Type;

export const preparationSignature = (request: Pick<PreparedTopicRequest, "title" | "source">) =>
  JSON.stringify({ title: request.title, source: request.source });

export interface TopicRepository {
  readonly prepare: (
    request: PreparedTopicRequest,
  ) => Effect.Effect<PrepareTopicResponse, TopicRepositoryError>;
  readonly get: (id: string) => Effect.Effect<StudyTopic, TopicRepositoryError>;
  readonly list: () => Effect.Effect<readonly StudyTopic[], TopicRepositoryError>;
  readonly remove: (id: string) => Effect.Effect<void, TopicRepositoryError>;
}

export const TopicRepository = Context.Service<TopicRepository>(
  "@proxus/server/topics/TopicRepository",
);

export type TopicPreparationError =
  InvalidTopicInput | MaterialNotFound | MaterialRepositoryError | TopicRepositoryError;

export interface TopicPreparationService {
  readonly prepare: (
    input: PrepareTopicInput,
  ) => Effect.Effect<PrepareTopicResponse, TopicPreparationError>;
}

export const TopicPreparationService = Context.Service<TopicPreparationService>(
  "@proxus/server/topics/TopicPreparationService",
);

export const TopicPreparationServiceLive = Layer.effect(
  TopicPreparationService,
  Effect.gen(function* () {
    const materials = yield* MaterialRepository;
    const topics = yield* TopicRepository;

    return {
      prepare: (input) =>
        Effect.gen(function* () {
          const decoded = yield* Schema.decodeUnknownEffect(PrepareTopicInput)(input).pipe(
            Effect.mapError(
              () =>
                new InvalidTopicInput({
                  message: "Indica un título, un material y al menos una página válida.",
                }),
            ),
          );
          const material = yield* materials.get(decoded.materialId);
          const pages = [...decoded.pages].sort((left, right) => left - right) as [
            number,
            ...number[],
          ];
          const invalidPage = pages.find((page) => page > material.pageCount);
          if (invalidPage !== undefined) {
            return yield* new InvalidTopicInput({
              message: `La página ${invalidPage} queda fuera del material, que tiene ${material.pageCount} páginas.`,
            });
          }
          const now = new Date(yield* Clock.currentTimeMillis).toISOString();
          return yield* topics.prepare({
            requestId: decoded.requestId.trim(),
            title: decoded.title.trim(),
            source: {
              materialId: material.id,
              title: material.title,
              fileName: material.fileName,
              uploadedAt: material.uploadedAt,
              pages,
            },
            now,
          });
        }),
    };
  }),
);
