import assert from "node:assert/strict";
import { test } from "node:test";
import { streamTutorMessage } from "../../web/src/domain/tutor/stream.ts";
import { invalidationsForToolCall } from "../../web/src/domain/tutor/invalidation.ts";
import { makePublicMessageProjector } from "../src/domain/agents/academic-tutor/public-messages.ts";

test("client detects truncated, malformed and failed streams; parses split UTF-8 lines", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  for (const [body, fails] of [
    ['{"type":"message","message":{"role":"assistant","content":"á"}}\n{"type":"done"}\n', false],
    ['{"type":"error","message":"Fallo"}\n', false],
    ['{"type":"message","message":{"role":"user","content":"hi"}}\n', true],
    ["garbage\n", true],
    ["", true],
  ] as const) {
    globalThis.fetch = async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            const bytes = new TextEncoder().encode(body);
            for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
            controller.close();
          },
        }),
      );
    const read = async () => {
      const events = [];
      for await (const event of streamTutorMessage({ input: "x", messages: [] }))
        events.push(event);
      return events;
    };
    if (fails) await assert.rejects(read());
    else assert.ok((await read()).length > 0);
  }
});

test("technical redaction removes nested JSON, errors and image base64 but preserves invalidation", () => {
  const project = makePublicMessageProjector();
  const call = project({
    role: "tool-call",
    name: "cli",
    input: { input: `artifacts create '{"expectedAnswer":"SECRET"}'` },
  });
  assert.deepEqual(invalidationsForToolCall(call), ["artifacts"]);
  const result = project({
    role: "tool-result",
    name: "cli",
    isFailure: false,
    result: { pages: [{ data: "SECRET" }], nested: '{"correctAnswer":"SECRET"}' },
  });
  const assistant = project({ role: "assistant", content: "SECRET" });
  assert.doesNotMatch(
    JSON.stringify([call, result, assistant]),
    /SECRET|expectedAnswer|correctAnswer/,
  );
});

test("technical redaction is scoped to one user turn", () => {
  const project = makePublicMessageProjector();
  project({ role: "user", content: "Create a quiz" });
  project({ role: "tool-call", name: "cli", input: { input: `artifacts create '{}'` } });
  project({ role: "tool-result", name: "cli", isFailure: false, result: "created" });
  const creationReply = project({ role: "assistant", content: "PRIVATE_ANSWER" });
  project({ role: "user", content: "Explain an unrelated concept" });
  const laterReply = project({ role: "assistant", content: "A normal answer" });

  assert.doesNotMatch(JSON.stringify(creationReply), /PRIVATE_ANSWER/);
  assert.deepEqual(laterReply, { role: "assistant", content: "A normal answer" });
});
