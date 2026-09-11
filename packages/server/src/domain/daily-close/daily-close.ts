import { Context, Data, Effect, Layer, Schema } from "effect";
import {
  DailyClose,
  DailyCloseState,
  PendingDailyCloseState,
  SaveDailyClose,
  UpdateDailyClose,
} from "@proxus/shared";
import { TopicRepository } from "../topics/topic.ts";

type State = typeof DailyCloseState.Type;
type Pending = typeof PendingDailyCloseState.Type;
type Close = typeof DailyClose.Type;

export class DailyCloseNotFound extends Data.TaggedError("DailyCloseNotFound")<{
  readonly closeId: string;
}> {}

export interface DailyCloseRepository {
  readonly get: (topicId: string) => Effect.Effect<State, unknown>;
  readonly save: (
    topicId: string,
    value: typeof SaveDailyClose.Type,
    activity: readonly string[],
  ) => Effect.Effect<State, unknown>;
  readonly latestPending: () => Effect.Effect<Close | null, unknown>;
  readonly resume: (topicId: string, closeId: string) => Effect.Effect<State, unknown>;
  readonly dismiss: (topicId: string, closeId: string) => Effect.Effect<State, unknown>;
}
export const DailyCloseRepository = Context.Service<DailyCloseRepository>("DailyCloseRepository");

export interface DailyCloseService {
  readonly get: (topicId: string) => Effect.Effect<State, unknown>;
  readonly save: (topicId: string, input: unknown) => Effect.Effect<State, unknown>;
  readonly pending: () => Effect.Effect<Pending, unknown>;
  readonly resume: (
    topicId: string,
    closeId: string,
    input: unknown,
  ) => Effect.Effect<State, unknown>;
  readonly dismiss: (
    topicId: string,
    closeId: string,
    input: unknown,
  ) => Effect.Effect<State, unknown>;
}
export const DailyCloseService = Context.Service<DailyCloseService>("DailyCloseService");

export const DailyCloseServiceLive = Layer.effect(
  DailyCloseService,
  Effect.gen(function* () {
    const repository = yield* DailyCloseRepository;
    const topics = yield* TopicRepository;
    const validateUpdate = (input: unknown) =>
      Schema.decodeUnknownEffect(UpdateDailyClose)(input).pipe(Effect.asVoid);
    return {
      get: repository.get,
      save: (topicId, input) =>
        Effect.gen(function* () {
          const value = yield* Schema.decodeUnknownEffect(SaveDailyClose)(input);
          return yield* repository.save(topicId, value, []);
        }),
      pending: () =>
        Effect.gen(function* () {
          const close = yield* repository.latestPending();
          if (close === null) return { pending: null };
          const topic = (yield* topics.list()).find((item) => item.id === close.topicId);
          return {
            pending: {
              close,
              topic: topic === undefined ? null : { id: topic.id, title: topic.title },
            },
          };
        }),
      resume: (topicId, closeId, input) =>
        validateUpdate(input).pipe(Effect.andThen(repository.resume(topicId, closeId))),
      dismiss: (topicId, closeId, input) =>
        validateUpdate(input).pipe(Effect.andThen(repository.dismiss(topicId, closeId))),
    };
  }),
);
