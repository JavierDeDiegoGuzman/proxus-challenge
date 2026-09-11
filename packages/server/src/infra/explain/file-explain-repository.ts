import { Effect, FileSystem, Layer, Path, Schema, Semaphore } from "effect";
import {
  ExplainConflict,
  ExplainRepository,
  ExplainRevisionConflict,
  ExplainSessionNotFound,
  ExplainStorageError,
  StoredExplainAggregate,
  type ExplainError,
  type ExplainRepository as Repo,
  type StoredExplainAggregate as Stored,
} from "../../domain/explain/explain.ts";
import { ExplainMessage, ExplainSession } from "@proxus/shared";

const LegacySession = Schema.Struct({
  id: Schema.String,
  blockId: Schema.String,
  blockVersion: Schema.Int,
  createdAt: Schema.String,
  messages: Schema.Array(ExplainMessage),
});
const LegacyAggregate = Schema.Struct({
  storageVersion: Schema.Literal(1),
  revision: Schema.Int,
  topicId: Schema.String,
  sessions: Schema.Array(LegacySession),
});
const V2Aggregate = Schema.Struct({
  storageVersion: Schema.Literal(2),
  revision: Schema.Int,
  topicId: Schema.String,
  sessions: Schema.Array(ExplainSession),
});
const V3WithoutProgress = Schema.Struct({
  storageVersion: Schema.Literal(3),
  revision: Schema.Int,
  topicId: Schema.String,
  sessions: Schema.Array(ExplainSession),
});
const progress = { version: 1 as const, concepts: [], questions: [] };
const empty = (topicId: string): Stored => ({
  storageVersion: 3,
  revision: 1,
  topicId,
  sessions: [],
});
export const FileExplainRepository = {
  make: (directory: string): Effect.Effect<Repo, never, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const locks = new Map<string, Semaphore.Semaphore>();
      const lock = (id: string) =>
        locks.get(id) ??
        (() => {
          const next = Semaphore.makeUnsafe(1);
          locks.set(id, next);
          return next;
        })();
      const fail = (reason: unknown) => new ExplainStorageError({ reason });
      const file = (id: string) => path.join(directory, `${encodeURIComponent(id)}.json`);
      const read = (id: string): Effect.Effect<Stored, ExplainError> =>
        Effect.gen(function* () {
          if (!(yield* fs.exists(file(id)).pipe(Effect.mapError(fail)))) return empty(id);
          const source = yield* fs.readFileString(file(id)).pipe(Effect.mapError(fail));
          const raw = yield* Effect.try({ try: () => JSON.parse(source), catch: fail });
          const legacy = Schema.decodeUnknownEffect(LegacyAggregate)(raw).pipe(
            Effect.map((value) => ({
              storageVersion: 3 as const,
              revision: value.revision,
              topicId: value.topicId,
              sessions: value.sessions.map((session) => ({ ...session, report: null, progress })),
            })),
            Effect.mapError(fail),
          );
          const v2 = Schema.decodeUnknownEffect(V2Aggregate)(raw).pipe(
            Effect.map((value) => ({
              storageVersion: 3 as const,
              revision: value.revision,
              topicId: value.topicId,
              sessions: value.sessions.map((session) => ({ ...session, progress })),
            })),
            Effect.mapError(fail),
            Effect.catch(() => legacy),
          );
          const v3 = Schema.decodeUnknownEffect(V3WithoutProgress)(raw).pipe(
            Effect.map((value) => ({
              storageVersion: 3 as const,
              revision: value.revision,
              topicId: value.topicId,
              sessions: value.sessions.map((session) => ({ ...session, progress })),
            })),
            Effect.mapError(fail),
            Effect.catch(() => v2),
          );
          return yield* Schema.decodeUnknownEffect(StoredExplainAggregate)(raw).pipe(
            Effect.mapError(fail),
            Effect.catch(() => v3),
          );
        });
      const write = (value: Stored) =>
        Effect.gen(function* () {
          yield* fs.makeDirectory(directory, { recursive: true }).pipe(Effect.mapError(fail));
          const temporary = path.join(directory, `.${crypto.randomUUID()}.tmp`);
          const encoded = yield* Schema.encodeUnknownEffect(StoredExplainAggregate)(value).pipe(
            Effect.mapError(fail),
          );
          yield* fs
            .writeFileString(temporary, `${JSON.stringify(encoded, null, 2)}\n`)
            .pipe(
              Effect.andThen(fs.rename(temporary, file(value.topicId))),
              Effect.mapError(fail),
              Effect.ensuring(fs.remove(temporary, { force: true }).pipe(Effect.ignore)),
            );
        });
      return {
        get: (id) => lock(id).withPermit(read(id)),
        start: (topicId, requestId, blockId, blockVersion, opening, initialProgress) =>
          lock(topicId).withPermit(
            Effect.gen(function* () {
              const current = yield* read(topicId);
              const existing = current.sessions.find(
                (session) =>
                  session.messages[0]?.requestId === requestId || session.id === requestId,
              );
              if (existing) return { aggregate: current, session: existing, created: false };
              const session = {
                id: crypto.randomUUID(),
                blockId,
                blockVersion,
                createdAt: opening.createdAt,
                messages: [opening],
                report: null,
                progress: initialProgress,
              };
              const next = {
                ...current,
                revision: current.revision + 1,
                sessions: [...current.sessions, session],
              };
              yield* write(next);
              return { aggregate: next, session, created: true };
            }),
          ),
        append: (topicId, sessionId, message, expectedRevision, nextProgress) =>
          lock(topicId).withPermit(
            Effect.gen(function* () {
              const current = yield* read(topicId);
              const session = current.sessions.find((item) => item.id === sessionId);
              if (!session) return yield* new ExplainSessionNotFound({ sessionId });
              if (session.report !== null)
                return yield* new ExplainConflict({
                  requestId: message.requestId ?? "message-after-finish",
                });
              const duplicate =
                message.requestId === null
                  ? undefined
                  : session.messages.find(
                      (item) => item.role === message.role && item.requestId === message.requestId,
                    );
              if (duplicate) {
                if (duplicate.content !== message.content)
                  return yield* new ExplainConflict({ requestId: message.requestId! });
                return current;
              }
              if (current.revision !== expectedRevision)
                return yield* new ExplainRevisionConflict({
                  expected: expectedRevision,
                  actual: current.revision,
                });
              const nextSession = {
                ...session,
                messages: [...session.messages, message],
                progress: nextProgress ?? session.progress,
              };
              const next = {
                ...current,
                revision: current.revision + 1,
                sessions: current.sessions.map((item) =>
                  item.id === sessionId ? nextSession : item,
                ),
              };
              yield* write(next);
              return next;
            }),
          ),
        finish: (topicId, sessionId, report, expectedRevision) =>
          lock(topicId).withPermit(
            Effect.gen(function* () {
              const current = yield* read(topicId);
              const session = current.sessions.find((item) => item.id === sessionId);
              if (!session) return yield* new ExplainSessionNotFound({ sessionId });
              if (session.report !== null) return current;
              if (current.revision !== expectedRevision)
                return yield* new ExplainRevisionConflict({
                  expected: expectedRevision,
                  actual: current.revision,
                });
              const nextSession = { ...session, report };
              const next = {
                ...current,
                revision: current.revision + 1,
                sessions: current.sessions.map((item) =>
                  item.id === sessionId ? nextSession : item,
                ),
              };
              yield* write(next);
              return next;
            }),
          ),
      };
    }),
  layer: (directory: string) =>
    Layer.effect(ExplainRepository)(FileExplainRepository.make(directory)),
};
