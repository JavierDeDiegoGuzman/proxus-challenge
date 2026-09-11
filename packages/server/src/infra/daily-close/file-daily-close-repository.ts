import { Clock, Effect, FileSystem, Layer, Path, Semaphore } from "effect";
import type { DailyClose, DailyCloseState, SaveDailyClose } from "@proxus/shared";
import { DailyCloseNotFound, DailyCloseRepository } from "../../domain/daily-close/daily-close.ts";

type State = typeof DailyCloseState.Type;
type Close = typeof DailyClose.Type;
const empty = (): State => ({ last: null, history: [] });
const normalise = (value: Close): Close => ({
  ...value,
  resumedAt: value.resumedAt ?? null,
  dismissedAt: value.dismissedAt ?? null,
  summary: value.summary ?? null,
});
const all = (state: State): readonly Close[] => [
  ...(state.history ?? []),
  ...(state.last === null ? [] : [state.last]),
];

export const FileDailyCloseRepository = {
  layer: (directory: string, dataDirectory = ".data") =>
    Layer.effect(DailyCloseRepository)(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const locks = new Map<string, Semaphore.Semaphore>();
        const file = (topicId: string) =>
          path.join(directory, `${encodeURIComponent(topicId)}.json`);
        const lockFor = (topicId: string) =>
          locks.get(topicId) ??
          (() => {
            const lock = Semaphore.makeUnsafe(1);
            locks.set(topicId, lock);
            return lock;
          })();
        const dayFor = (timestamp: string, timeZone: string) => {
          const parts = new Intl.DateTimeFormat("en-CA", {
            timeZone,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }).formatToParts(new Date(timestamp));
          const part = (type: string) => parts.find((item) => item.type === type)?.value;
          return `${part("year")}-${part("month")}-${part("day")}`;
        };
        const allJson = (folder: string) =>
          Effect.gen(function* () {
            const target = path.join(dataDirectory, folder);
            if (!(yield* fs.exists(target))) return [];
            const names = yield* fs
              .readDirectory(target)
              .pipe(Effect.catch(() => Effect.succeed([])));
            return yield* Effect.forEach(
              names.filter((name) => name.endsWith(".json")),
              (name) =>
                fs.readFileString(path.join(target, name)).pipe(
                  Effect.map((raw) => {
                    try {
                      return JSON.parse(raw);
                    } catch {
                      return null;
                    }
                  }),
                  Effect.catch(() => Effect.succeed(null)),
                ),
              { concurrency: 8 },
            ).pipe(Effect.map((values) => values.filter((value): value is any => value !== null)));
          });
        const summaryFor = (activity: (typeof SaveDailyClose.Type)["activity"]) =>
          Effect.gen(function* () {
            if (activity === undefined) return null;
            const onDay = (timestamp: unknown) =>
              typeof timestamp === "string" &&
              dayFor(timestamp, activity.timeZone) === activity.day;
            const [practice, exams, explain, recall] = yield* Effect.all(
              [allJson("practice"), allJson("final-exams"), allJson("explain"), allJson("recall")],
              { concurrency: "unbounded" },
            );
            const completedBatches = practice.flatMap((item) =>
              (item.batches ?? []).filter(
                (batch: any) =>
                  batch.completed &&
                  (item.attempts ?? []).some(
                    (attempt: any) => attempt.batchId === batch.id && onDay(attempt.answeredAt),
                  ),
              ),
            ).length;
            const openAnswers = practice
              .flatMap((item) => item.open?.attempts ?? [])
              .filter(
                (attempt: any) =>
                  attempt.evaluation?.status === "evaluated" && onDay(attempt.answeredAt),
              ).length;
            const socraticMessages = explain
              .flatMap((item) => item.sessions ?? [])
              .flatMap((session: any) => session.messages ?? [])
              .filter(
                (message: any) => message.role === "student" && onDay(message.createdAt),
              ).length;
            const recallAttempts = recall
              .flatMap((item) => item.attempts ?? [])
              .filter((attempt: any) => onDay(attempt.answeredAt)).length;
            const completedExams = exams.filter(
              (exam) => exam.status === "completed" && onDay(exam.completedAt),
            ).length;
            return {
              ...activity,
              activeSeconds: Math.max(0, activity.activeSeconds),
              completedBatches,
              completedExams,
              socraticMessages,
              openAnswers,
              recallAttempts,
            };
          });
        const read = (topicId: string): Effect.Effect<State, unknown> =>
          Effect.gen(function* () {
            if (!(yield* fs.exists(file(topicId)))) return empty();
            const raw = JSON.parse(yield* fs.readFileString(file(topicId))) as Partial<State>;
            return {
              last: raw.last === null || raw.last === undefined ? null : normalise(raw.last),
              history: Array.isArray(raw.history) ? raw.history.map(normalise) : [],
            };
          });
        const write = (topicId: string, state: State): Effect.Effect<void, unknown> =>
          Effect.gen(function* () {
            yield* fs.makeDirectory(directory, { recursive: true });
            const temporary = `${file(topicId)}.${crypto.randomUUID()}.tmp`;
            yield* fs
              .writeFileString(temporary, `${JSON.stringify(state)}\n`)
              .pipe(
                Effect.andThen(fs.rename(temporary, file(topicId))),
                Effect.ensuring(fs.remove(temporary, { force: true }).pipe(Effect.ignore)),
              );
          });
        const mark = (topicId: string, closeId: string, field: "resumedAt" | "dismissedAt") =>
          lockFor(topicId).withPermit(
            Effect.gen(function* () {
              const current = yield* read(topicId);
              if (!all(current).some((close) => close.id === closeId))
                return yield* new DailyCloseNotFound({ closeId });
              const timestamp = new Date(yield* Clock.currentTimeMillis).toISOString();
              const update = (close: Close): Close =>
                close.id === closeId && close[field] === null
                  ? { ...close, [field]: timestamp }
                  : close;
              const next: State = {
                last: current.last === null ? null : update(current.last),
                history: (current.history ?? []).map(update),
              };
              yield* write(topicId, next);
              return next;
            }),
          );
        return {
          get: (topicId) => lockFor(topicId).withPermit(read(topicId)),
          save: (topicId, value: typeof SaveDailyClose.Type, activity: readonly string[]) =>
            lockFor(topicId).withPermit(
              Effect.gen(function* () {
                const current = yield* read(topicId);
                if (all(current).some((close) => close.requestId === value.requestId))
                  return current;
                const summary = yield* summaryFor(value.activity);
                const { activity: _activity, ...input } = value;
                const last: Close = {
                  id: crypto.randomUUID(),
                  ...input,
                  topicId,
                  closedAt: new Date(yield* Clock.currentTimeMillis).toISOString(),
                  activity: [...activity],
                  resumedAt: null,
                  dismissedAt: null,
                  summary,
                };
                const next: State = {
                  last,
                  history:
                    current.last === null
                      ? (current.history ?? [])
                      : [...(current.history ?? []), current.last],
                };
                yield* write(topicId, next);
                return next;
              }),
            ),
          latestPending: () =>
            Effect.gen(function* () {
              if (!(yield* fs.exists(directory))) return null;
              const names = yield* fs.readDirectory(directory);
              const states = yield* Effect.forEach(
                names.filter((name) => name.endsWith(".json")),
                (name) => read(decodeURIComponent(name.slice(0, -5))),
              );
              return (
                states
                  .flatMap(all)
                  .filter((close) => close.resumedAt === null && close.dismissedAt === null)
                  .sort((left, right) => right.closedAt.localeCompare(left.closedAt))[0] ?? null
              );
            }),
          resume: (topicId, closeId) => mark(topicId, closeId, "resumedAt"),
          dismiss: (topicId, closeId) => mark(topicId, closeId, "dismissedAt"),
        };
      }),
    ),
};
