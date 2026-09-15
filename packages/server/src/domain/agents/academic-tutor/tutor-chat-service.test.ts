import assert from "node:assert/strict";
import { Effect, Layer, Stream } from "effect";
import { LanguageModel, Response } from "effect/unstable/ai";
import type { TutorChatStreamEvent } from "@proxus/shared";
import { MaterialRepository } from "../../materials/material.ts";
import { TraceRepository } from "../../observability/trace.ts";
import { TutorChatService, TutorChatServiceLive } from "./tutor-chat-service.ts";
import { InMemoryArtifactRepository, InMemoryProfileRepository, makeMaterialRepository } from "./evals/support.ts";

/**
 * The chat stream, against a scripted model.
 *
 * Covers the "open it from the chat" fix: an artifact created during a run is
 * announced beside the conversation, with the id the button needs, while the
 * messages the model sees never carry that id.
 */

const text = (value: string): Response.PartEncoded => ({ type: "text", text: value });
const call = (input: string): Response.PartEncoded => ({
  type: "tool-call",
  id: `call_${crypto.randomUUID()}`,
  name: "cli",
  params: { input },
  providerExecuted: false
});

const scriptedModel = (script: readonly (readonly Response.PartEncoded[])[]) => {
  let step = 0;
  return Layer.effect(
    LanguageModel.LanguageModel,
    LanguageModel.make({
      generateText: () => Effect.sync(() => [...(script[Math.min(step++, script.length - 1)] ?? [])]),
      streamText: () => Stream.empty
    })
  );
};

const QUIZ = `artifacts create '{"kind":"quiz","title":"Quiz de redes","questions":[{"type":"true-false","id":"q1","prompt":"TCP es orientado a conexión","correctAnswer":true,"explanation":"Establece conexión antes de enviar."}]}'`;

const services = Layer.mergeAll(
  InMemoryArtifactRepository,
  InMemoryProfileRepository,
  Layer.succeed(MaterialRepository)(makeMaterialRepository([])),
  Layer.succeed(TraceRepository)({ append: () => Effect.void, list: () => Effect.succeed([]) })
);

const collect = (script: readonly (readonly Response.PartEncoded[])[]) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const service = yield* TutorChatService;
      const events = yield* Stream.runCollect(
        service.streamMessage({ input: "Hazme un quiz de redes", messages: [] }).pipe(
          Stream.provide(scriptedModel(script))
        )
      );
      return [...events] as TutorChatStreamEvent[];
    }).pipe(Effect.provide(TutorChatServiceLive.pipe(Layer.provide(services))))
  );

let passed = 0;
const check = async (name: string, run: () => Promise<void>) => {
  await run();
  passed++;
  console.log(`  ✓ ${name}`);
};

console.log("tutor.chat-stream");

await check("crear un quiz emite un evento artifact con su id, después del resultado de la tool", async () => {
  const events = await collect([[call(QUIZ)], [text("Tienes el quiz en tu panel.")]]);
  const types = events.map((event) => event.type === "message" ? `message:${event.message.role}` : event.type);
  assert.deepEqual(types, ["message:user", "message:tool-call", "message:tool-result", "artifact", "message:assistant", "done"]);
  const artifact = events.find((event) => event.type === "artifact");
  assert.ok(artifact?.type === "artifact");
  assert.deepEqual(artifact.artifact, { id: "artifact-1", kind: "quiz", title: "Quiz de redes" });
});

await check("el id del artefacto no aparece en ningún mensaje de la conversación", async () => {
  const events = await collect([[call(QUIZ)], [text("Tienes el quiz en tu panel.")]]);
  const conversation = JSON.stringify(events.flatMap((event) => event.type === "message" ? [event.message] : []));
  assert.ok(!conversation.includes("artifact-1"));
});

await check("si la creación falla no se anuncia ningún artefacto", async () => {
  const events = await collect([[call(`artifacts create '{"kind":"quiz"}'`)], [text("No he podido crearlo.")]]);
  assert.equal(events.some((event) => event.type === "artifact"), false);
});

console.log(`\n  ${passed} assertions passed`);
