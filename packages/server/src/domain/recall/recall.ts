import { Clock, Context, Data, Effect, Layer, Schema } from "effect";
import { LanguageModel } from "effect/unstable/ai";
import { RecallAttempt, RecallFeedback, SubmitRecallInput } from "@proxus/shared";
import { StudyRepository, type StoredStudyBlock } from "../study/study.ts";
import { TopicRepository } from "../topics/topic.ts";
const Text = Schema.NonEmptyString.check(Schema.makeFilter((value) => value.trim().length > 0));
export const StoredRecall = Schema.Struct({
  storageVersion: Schema.Literal(1),
  revision: Schema.Int,
  topicId: Text,
  activeBlockId: Schema.NullOr(Text),
  attempts: Schema.Array(RecallAttempt),
});
export type StoredRecall = typeof StoredRecall.Type;
export class RecallConflict extends Data.TaggedError("RecallConflict")<{
  readonly requestId: string;
}> {}
export class RecallRevisionConflict extends Data.TaggedError("RecallRevisionConflict")<{
  readonly expected: number;
  readonly actual: number;
}> {}
export class RecallStorageError extends Data.TaggedError("RecallStorageError")<{
  readonly reason: unknown;
}> {}
export class RecallEvaluationError extends Data.TaggedError("RecallEvaluationError")<{
  readonly reason: unknown;
}> {}
export type RecallError = unknown;
export interface RecallRepository {
  get(topicId: string): Effect.Effect<StoredRecall, RecallError>;
  save(
    topicId: string,
    attempt: typeof RecallAttempt.Type,
    expectedRevision: number,
  ): Effect.Effect<StoredRecall, RecallError>;
}
export const RecallRepository = Context.Service<RecallRepository>(
  "@proxus/server/recall/RecallRepository",
);
export interface RecallEvaluator {
  evaluate(
    block: StoredStudyBlock,
    answer: string,
  ): Effect.Effect<typeof RecallFeedback.Type, RecallEvaluationError>;
}
export const RecallEvaluator = Context.Service<RecallEvaluator>(
  "@proxus/server/recall/RecallEvaluator",
);
const publicState = (value: StoredRecall): any => ({
  schemaVersion: 1,
  revision: value.revision,
  topicId: value.topicId,
  activeBlockId: value.activeBlockId,
  attempts: value.attempts,
});
export interface RecallService {
  get(topicId: string): Effect.Effect<any, RecallError>;
  submit(topicId: string, input: unknown): Effect.Effect<any, RecallError>;
}
export const RecallService = Context.Service<RecallService>("@proxus/server/recall/RecallService");
export const RecallServiceLive = Layer.effect(
  RecallService,
  Effect.gen(function* () {
    const topics = yield* TopicRepository,
      studies = yield* StudyRepository,
      repository = yield* RecallRepository,
      evaluator = yield* RecallEvaluator;
    return {
      get: (topicId) =>
        Effect.gen(function* () {
          yield* topics.get(topicId);
          return publicState(yield* repository.get(topicId));
        }),
      submit: (topicId, input) =>
        Effect.gen(function* () {
          const value = yield* Schema.decodeUnknownEffect(SubmitRecallInput)(input).pipe(
            Effect.mapError((reason) => new RecallEvaluationError({ reason })),
          );
          yield* topics.get(topicId);
          const current = yield* repository.get(topicId);
          const duplicate = current.attempts.find((a) => a.requestId === value.requestId);
          if (duplicate) return { attempt: duplicate, recall: publicState(current) };
          const study = yield* studies.get(topicId);
          const block = study.blocks.find((b) => b.id === value.blockId);
          if (!block) return yield* new RecallEvaluationError({ reason: "Bloque no encontrado" });
          const feedback = yield* evaluator.evaluate(block, value.answer).pipe(
            Effect.catch(() =>
              Effect.succeed({
                status: "not-evaluable" as const,
                remembered: [],
                missing: [],
                corrections: [],
                summary: "No he podido comprobar esta parte. Puedes reintentar o volver a leer.",
              }),
            ),
          );
          const attempt: typeof RecallAttempt.Type = {
            id: crypto.randomUUID(),
            ...value,
            answeredAt: new Date(yield* Clock.currentTimeMillis).toISOString(),
            feedback,
          };
          const saved = yield* repository.save(topicId, attempt, value.expectedRevision);
          return { attempt, recall: publicState(saved) };
        }),
    };
  }),
);
const clean = (text: string) =>
  text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
export const RecallEvaluatorLive = Layer.effect(
  RecallEvaluator,
  Effect.gen(function* () {
    const model = yield* LanguageModel.LanguageModel;
    return {
      evaluate: (block, answer) =>
        LanguageModel.generateText({
          prompt: [
            {
              role: "system" as const,
              content:
                "Evalúa una reconstrucción por ideas, acepta paráfrasis y no penalices estilo. Devuelve solo JSON.",
            },
            {
              role: "user" as const,
              content: `TEXTO DEL BLOQUE: ${block.content}\nEvalúa la respuesta: ${answer}\nJSON {status:evaluated|not-evaluable, remembered:string[], missing:string[], corrections:[{claim,correction,reason}], summary:string}. Una omisión no es corrección; ante ambigüedad usa not-evaluable.`,
            },
          ],
          toolChoice: "none",
        }).pipe(
          Effect.provideService(LanguageModel.LanguageModel, model),
          Effect.timeout("60 seconds"),
          Effect.flatMap((r) =>
            Effect.try({
              try: () => JSON.parse(clean(r.text)),
              catch: (reason) => new RecallEvaluationError({ reason }),
            }),
          ),
          Effect.flatMap((raw) =>
            Schema.decodeUnknownEffect(RecallFeedback)(raw).pipe(
              Effect.mapError((reason) => new RecallEvaluationError({ reason })),
            ),
          ),
          Effect.mapError((reason) =>
            reason instanceof RecallEvaluationError
              ? reason
              : new RecallEvaluationError({ reason }),
          ),
        ),
    };
  }),
);
