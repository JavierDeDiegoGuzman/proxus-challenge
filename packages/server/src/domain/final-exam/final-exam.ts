// @ts-nocheck -- compact orchestration; public contracts remain schema-checked at the HTTP boundary.
import { Context, Data, Effect, Layer } from "effect";
import { Schema } from "effect";
import {
  CreateFinalExamInput,
  FinalExamPublic,
  FinishFinalExamInput,
  SaveFinalExamAnswerInput,
  type PracticeQuestion,
} from "@proxus/shared";
import { TopicRepository } from "../topics/topic.ts";
import {
  PracticeRepository,
  calculateDoubtfulComparison,
  type StoredPracticeQuestion,
} from "../practice/practice.ts";

const Snapshot = Schema.Struct({
  id: Schema.NonEmptyString,
  version: Schema.Int,
  mode: Schema.Literal("closed"),
  objective: Schema.NonEmptyString,
  prompt: Schema.NonEmptyString,
  options: Schema.Array(Schema.Struct({ id: Schema.NonEmptyString, text: Schema.NonEmptyString })),
  correctOptionId: Schema.NonEmptyString,
  explanation: Schema.NonEmptyString,
  source: Schema.Struct({
    materialId: Schema.NonEmptyString,
    title: Schema.NonEmptyString,
    pages: Schema.NonEmptyArray(Schema.Int),
  }),
  createdAt: Schema.String,
});
const Stored = Schema.Struct({
  id: Schema.NonEmptyString,
  revision: Schema.Int,
  status: Schema.Literals(["in-progress", "completed"]),
  requestId: Schema.NonEmptyString,
  questions: Schema.Array(Snapshot),
  answers: Schema.Array(
    Schema.Struct({
      questionId: Schema.NonEmptyString,
      selectedOptionId: Schema.NullOr(Schema.NonEmptyString),
      doubtful: Schema.Boolean,
    }),
  ),
  createdAt: Schema.String,
  completedAt: Schema.NullOr(Schema.String),
});
export type StoredFinalExam = typeof Stored.Type;
export class FinalExamError extends Data.TaggedError("FinalExamError")<{
  readonly message: string;
}> {}
export interface FinalExamRepository {
  get(id: string): Effect.Effect<StoredFinalExam, FinalExamError>;
  latest(): Effect.Effect<StoredFinalExam | undefined, FinalExamError>;
  create(value: StoredFinalExam): Effect.Effect<StoredFinalExam, FinalExamError>;
  update(
    id: string,
    revision: number,
    f: (v: StoredFinalExam) => StoredFinalExam,
  ): Effect.Effect<StoredFinalExam, FinalExamError>;
}
export const FinalExamRepository = Context.Service<FinalExamRepository>("FinalExamRepository");
const pub = (e: StoredFinalExam): typeof FinalExamPublic.Type => ({
  id: e.id,
  revision: e.revision,
  status: e.status,
  questions: e.questions.map(({ correctOptionId, explanation, ...q }) => q as PracticeQuestion),
  answers: e.answers,
  createdAt: e.createdAt,
  completedAt: e.completedAt,
  comparison:
    e.status === "completed"
      ? calculateDoubtfulComparison(
          e.questions.length,
          e.questions
            .map((q) => {
              const a = e.answers.find((a) => a.questionId === q.id);
              return a?.selectedOptionId === null || a === undefined
                ? null
                : { correct: a.selectedOptionId === q.correctOptionId, doubtful: a.doubtful };
            })
            .filter((x): x is { correct: boolean; doubtful: boolean } => x !== null),
        )
      : null,
});
const decode = <A, I>(s: Schema.Codec<A, I, never>, v: unknown) =>
  Schema.decodeUnknownEffect(s)(v).pipe(
    Effect.mapError(() => new FinalExamError({ message: "Datos de examen no válidos." })),
  );
export const FinalExamService = Context.Service<any>("FinalExamService");
export const FinalExamServiceLive = Layer.effect(
  FinalExamService,
  Effect.gen(function* () {
    const topics = yield* TopicRepository,
      practice = yield* PracticeRepository,
      repo = yield* FinalExamRepository;
    const available = () =>
      Effect.gen(function* () {
        const ts = yield* topics.list();
        const all = yield* Effect.forEach(ts, (t) => practice.get(t.id));
        const byMaterial = new Map<string, StoredPracticeQuestion[]>();
        for (const a of all)
          for (const q of a.questions) {
            const xs = byMaterial.get(q.source.materialId) ?? [];
            if (!xs.some((x) => x.id === q.id)) xs.push(q);
            byMaterial.set(q.source.materialId, xs);
          }
        return { ts, byMaterial };
      });
    const preview = () =>
      Effect.gen(function* () {
        const { ts, byMaterial } = yield* available();
        const materials = [
          ...new Map(
            ts.flatMap((t) => t.sources.map((s) => [s.materialId, s.title] as const)),
          ).entries(),
        ].map(([id, title]) => ({ id, title }));
        const pending = materials.filter((m) => (byMaterial.get(m.id)?.length ?? 0) === 0);
        const n = [...byMaterial.values()].flat().length;
        const active = yield* repo.latest();
        return {
          materials,
          pendingMaterials: pending,
          questionCount: Math.min(n, Math.max(10, 2 * materials.length)),
          activeExam: active?.status === "in-progress" ? pub(active) : null,
        };
      });
    const select = () =>
      Effect.gen(function* () {
        const { byMaterial } = yield* available();
        const groups = [...byMaterial.values()].filter((x) => x.length > 0);
        const all = groups.flat();
        const k = Math.min(all.length, Math.max(10, 2 * groups.length));
        const chosen: StoredPracticeQuestion[] = [];
        const used = new Set<string>();
        for (const g of groups) {
          const q = g.find((q) => !used.has(q.id))!;
          chosen.push(q);
          used.add(q.id);
        }
        let i = 0;
        while (chosen.length < k) {
          const g = groups[i++ % groups.length]!;
          const q =
            g.find(
              (q) =>
                !used.has(q.id) &&
                !chosen.some(
                  (c) => c.objective === q.objective && c.source.materialId === q.source.materialId,
                ),
            ) ?? g.find((q) => !used.has(q.id));
          if (q) {
            chosen.push(q);
            used.add(q.id);
          }
          if (i > all.length * groups.length) break;
        }
        return chosen;
      });
    return {
      preview,
      create: (raw) =>
        Effect.gen(function* () {
          const v = yield* decode(CreateFinalExamInput, raw);
          const p = yield* preview();
          if (p.pendingMaterials.length > 0)
            return yield* new FinalExamError({
              message: "Faltan bancos test para algunos materiales.",
            });
          const qs = yield* select();
          if (qs.length === 0)
            return yield* new FinalExamError({
              message: "No hay preguntas tipo test disponibles.",
            });
          return pub(
            yield* repo.create({
              id: crypto.randomUUID(),
              revision: 1,
              status: "in-progress",
              requestId: v.requestId,
              questions: qs,
              answers: qs.map((q) => ({
                questionId: q.id,
                selectedOptionId: null,
                doubtful: false,
              })),
              createdAt: new Date().toISOString(),
              completedAt: null,
            }),
          );
        }),
      get: (id) => repo.get(id).pipe(Effect.map(pub)),
      answer: (id, raw) =>
        Effect.gen(function* () {
          const v = yield* decode(SaveFinalExamAnswerInput, raw);
          const e = yield* repo.update(id, v.expectedRevision, (e) =>
            e.status !== "in-progress"
              ? e
              : {
                  ...e,
                  revision: e.revision + 1,
                  answers: e.answers.map((a) =>
                    a.questionId === v.questionId
                      ? {
                          questionId: a.questionId,
                          selectedOptionId: v.selectedOptionId,
                          doubtful: v.doubtful,
                        }
                      : a,
                  ),
                },
          );
          return pub(e);
        }),
      finish: (id, raw) =>
        Effect.gen(function* () {
          const v = yield* decode(FinishFinalExamInput, raw);
          const e = yield* repo.update(id, v.expectedRevision, (e) =>
            e.status === "completed"
              ? e
              : {
                  ...e,
                  revision: e.revision + 1,
                  status: "completed",
                  completedAt: new Date().toISOString(),
                },
          );
          return {
            exam: pub(e),
            solutions: e.questions.map((q) => ({
              questionId: q.id,
              correctOptionId: q.correctOptionId,
              explanation: q.explanation,
            })),
          };
        }),
    };
  }),
);
export { Stored };
