import assert from "node:assert/strict";
import { Effect, Layer, Stream } from "effect";
import { LanguageModel, Response } from "effect/unstable/ai";
import { AgentHarness } from "./harness.ts";
import { AgentSession, renderPrompt } from "./session.ts";
import { AgentMessage, type AgentMessage as AgentMessageType } from "./message.ts";
import { makeMaterialCommands } from "../academic-tutor/material-commands.ts";
import { makeMaterialRepository } from "../academic-tutor/evals/support.ts";

/**
 * Harness behaviour against a scripted model, without an API key.
 *
 * Three groups. The controls pin down what already worked, so a failure
 * elsewhere cannot be blamed on the mock. The root-cause checks describe the
 * failure a reviewer hit in real use, a tool call reaching the student as text,
 * and its cause: the history handed the model its own tool calls back as prose.
 * They were written failing, before the fix, as its definition of done. The
 * safety-net checks cover what the harness does if a model writes a call as text
 * anyway.
 */

const text = (value: string): Response.PartEncoded => ({ type: "text", text: value });

const call = (name: string, params: Record<string, unknown>, signature?: string): Response.PartEncoded => ({
  type: "tool-call",
  id: `call_${crypto.randomUUID()}`,
  name,
  params,
  providerExecuted: false,
  ...(signature === undefined ? {} : { metadata: { google: { thoughtSignature: signature } } })
});

const LEAK = `Tool call cli: {"input":"artifacts create '{\\"kind\\":\\"quiz\\"}'"}`;

type ScriptedPart = Response.PartEncoded;
type Prompt = LanguageModel.ProviderOptions["prompt"];

/** A model that answers from a script and remembers every prompt it received. */
const scriptedModel = (script: readonly (readonly ScriptedPart[])[]) => {
  const prompts: Prompt[] = [];
  let step = 0;

  const layer = Layer.effect(
    LanguageModel.LanguageModel,
    LanguageModel.make({
      generateText: (options) => Effect.sync(() => {
        prompts.push(options.prompt);
        const parts = script[Math.min(step, script.length - 1)] ?? [text("fin")];
        step++;
        return [...parts];
      }),
      streamText: () => Stream.empty
    })
  );

  return { layer, prompts };
};

const harness = AgentHarness.make({
  name: "Tutor de prueba",
  skills: [],
  commands: [makeMaterialCommands(makeMaterialRepository([]))]
});

const session = AgentSession.make(harness);

const run = async (
  script: readonly (readonly ScriptedPart[])[],
  options: { readonly maxSteps?: number; readonly messages?: readonly AgentMessageType[] } = {}
) => {
  const model = scriptedModel(script);
  const result = await Effect.runPromise(
    session.run({ input: "Hola", maxSteps: options.maxSteps ?? 6, messages: options.messages ?? [] }).pipe(
      Effect.provide(Layer.mergeAll(harness.layer, model.layer))
    )
  );
  return { result, prompts: model.prompts };
};

type Part = { readonly type: string } & Record<string, unknown>;

const partsOf = (prompt: Prompt) =>
  prompt.content.map((message) => ({
    role: message.role,
    parts: (typeof message.content === "string"
      ? [{ type: "text", text: message.content }]
      : message.content) as readonly Part[]
  }));

const textOf = (message: { readonly parts: readonly Part[] }) =>
  message.parts.flatMap((part) => part.type === "text" ? [String(part["text"])] : []).join("\n");

interface Check {
  readonly kind: "control" | "causa raíz" | "red de seguridad";
  readonly name: string;
  readonly run: () => Promise<void>;
}

const checks: readonly Check[] = [
  {
    kind: "control",
    name: "una llamada nativa seguida de texto termina y se marca clean",
    run: async () => {
      const { result } = await run([[call("cli", { input: "materials list" })], [text("No tienes materiales subidos.")]]);
      assert.equal(result.trace.terminationReason, "completed");
      assert.equal(result.trace.attribution, "clean");
      assert.equal(result.output, "No tienes materiales subidos.");
      assert.equal(result.newMessages.filter((message) => message.role === "tool-call").length, 1);
    }
  },
  {
    kind: "control",
    name: "una tool que falla se marca tool-failure",
    run: async () => {
      const { result } = await run([[call("cli", { input: "comando-que-no-existe" })], [text("No he podido hacerlo.")]]);
      assert.ok(result.trace.signals.includes("tool-failure"));
    }
  },
  {
    kind: "control",
    name: "quedarse sin pasos se marca step-budget-exhausted",
    run: async () => {
      const { result } = await run([[call("cli", { input: "materials list" })]], { maxSteps: 2 });
      assert.ok(result.trace.signals.includes("step-budget-exhausted"));
    }
  },
  {
    kind: "causa raíz",
    name: "el historial no le devuelve al modelo sus llamadas como texto",
    run: async () => {
      const { prompts } = await run([[call("cli", { input: "materials list" })], [text("Listo.")]]);
      const second = prompts[1];
      assert.ok(second !== undefined, "el modelo debería haberse llamado dos veces");
      const leaked = partsOf(second).filter((message) => /Tool (?:call|result)\s/i.test(textOf(message)));
      assert.equal(
        leaked.length,
        0,
        `el modelo ve el formato falso en: ${leaked.map((message) => `${message.role} "${textOf(message).slice(0, 60)}"`).join(" | ")}`
      );
    }
  },
  {
    kind: "causa raíz",
    name: "la llamada vuelve como parte tool-call y su resultado como tool-result con el mismo id",
    run: async () => {
      const { prompts } = await run([[call("cli", { input: "materials list" })], [text("Listo.")]]);
      const messages = partsOf(prompts[1]!);
      const toolCall = messages.flatMap((message) => message.role === "assistant" ? message.parts : []).find((part) => part.type === "tool-call");
      const toolResult = messages.flatMap((message) => message.role === "tool" ? message.parts : []).find((part) => part.type === "tool-result");
      assert.ok(toolCall !== undefined, "ningún mensaje del asistente lleva una parte tool-call");
      assert.ok(toolResult !== undefined, "ningún mensaje tool lleva una parte tool-result");
      assert.equal(toolResult["id"], toolCall["id"]);
    }
  },
  {
    kind: "causa raíz",
    name: "la firma de pensamiento del proveedor vuelve con su llamada",
    run: async () => {
      const { result, prompts } = await run([[call("cli", { input: "materials list" }, "firma-1")], [text("Listo.")]]);
      const stored = result.newMessages.find((message) => message.role === "tool-call");
      assert.equal(stored?.role === "tool-call" ? stored.signature : undefined, "firma-1");
      const toolCall = partsOf(prompts[1]!).flatMap((message) => message.parts).find((part) => part.type === "tool-call");
      assert.deepEqual((toolCall?.["options"] as Record<string, unknown> | undefined)?.["google"], { thoughtSignature: "firma-1" });
    }
  },
  {
    kind: "causa raíz",
    name: "un historial guardado sin ids empareja cada resultado con su llamada",
    run: async () => {
      const prompt = renderPrompt("sistema", [
        AgentMessage.user("hola"),
        AgentMessage.toolCall("cli", { input: "materials list" }),
        AgentMessage.toolCall("load_skill", { name: "x" }),
        AgentMessage.toolResult("load_skill", "skill", false),
        AgentMessage.toolResult("cli", "lista", false),
        AgentMessage.assistant("ok")
      ]);
      const assistant = prompt[2];
      const tool = prompt[3];
      assert.ok(assistant?.role === "assistant" && Array.isArray(assistant.content));
      assert.ok(tool?.role === "tool");
      const callIds = new Map(assistant.content.map((part) => [part.type === "tool-call" ? part.name : "", part.type === "tool-call" ? part.id : ""]));
      for (const part of tool.content) {
        assert.ok(part.type === "tool-result");
        assert.equal(part.id, callIds.get(part.name), `el resultado de ${part.name} no apunta a su llamada`);
      }
    }
  },
  {
    kind: "causa raíz",
    name: "las páginas renderizadas van como imágenes después del resultado",
    run: async () => {
      const pages = {
        type: "material-page-images",
        material: { id: "redes", title: "Redes", fileName: "redes.pdf", pageCount: 3, uploadedAt: "2026-09-15" },
        pages: [{ page: 1, mediaType: "image/png", data: "data:image/png;base64,AAAA" }]
      };
      const prompt = renderPrompt("sistema", [
        AgentMessage.toolCall("cli", { input: "materials view redes 1" }, { id: "c1" }),
        AgentMessage.toolResult("cli", pages, false, "c1")
      ]);
      assert.deepEqual(prompt.map((message) => message.role), ["system", "assistant", "tool", "user"]);
      const images = prompt[3];
      assert.ok(images?.role === "user" && Array.isArray(images.content));
      assert.ok(images.content.some((part) => part.type === "file"));
    }
  },
  {
    kind: "red de seguridad",
    name: "una llamada escrita como texto no se clasifica como clean",
    run: async () => {
      const { result } = await run([[text(LEAK)]]);
      assert.notEqual(result.trace.attribution, "clean", "la traza da por buena una respuesta que es una llamada sin ejecutar");
      assert.ok(result.trace.signals.includes("tool-call-as-text"), "falta la señal tool-call-as-text");
    }
  },
  {
    kind: "red de seguridad",
    name: "la llamada escrita como texto no llega al estudiante ni se queda en el historial",
    run: async () => {
      const { result } = await run([[text(LEAK)]]);
      assert.ok(!result.output.includes("Tool call"), `el estudiante recibe: ${result.output.slice(0, 80)}`);
      assert.ok(result.trace.signals.includes("answer-withheld"));
      assert.ok(
        !result.newMessages.some((message) => message.role === "assistant" && message.content.includes("Tool call")),
        "la llamada falsa queda en el historial como si hubiera ocurrido"
      );
    }
  },
  {
    kind: "red de seguridad",
    name: "tras la corrección, la respuesta buena es la que llega",
    run: async () => {
      const { result, prompts } = await run([[text(LEAK)], [text("Aquí tienes la explicación.")]]);
      assert.equal(result.output, "Aquí tienes la explicación.");
      assert.ok(result.trace.signals.includes("tool-call-as-text"));
      assert.ok(!result.trace.signals.includes("answer-withheld"));
      const last = partsOf(prompts[1]!).at(-1);
      assert.ok(last?.role === "user" && textOf(last).includes("Aviso del sistema"), "el segundo intento no lleva la corrección");
      assert.ok(!partsOf(prompts[1]!).some((message) => textOf(message).includes("Tool call")), "el segundo intento sigue viendo la fuga");
    }
  },
  {
    kind: "red de seguridad",
    name: "una respuesta vacía se vuelve a pedir en vez de mostrar un resultado de tool",
    run: async () => {
      const { result } = await run([[call("cli", { input: "materials list" })], [], [text("No tienes materiales.")]]);
      assert.equal(result.output, "No tienes materiales.");
    }
  },
  {
    kind: "red de seguridad",
    name: "al agotar los pasos, se pide una respuesta final sin herramientas y es la que llega",
    run: async () => {
      const { result, prompts } = await run(
        [[call("cli", { input: "materials list" })], [call("cli", { input: "materials list" })], [text("He revisado tus materiales: no tienes ninguno subido.")]],
        { maxSteps: 2 }
      );
      assert.equal(result.output, "He revisado tus materiales: no tienes ninguno subido.");
      assert.ok(result.trace.signals.includes("budget-wrap-up"));
      assert.ok(!result.trace.signals.includes("step-budget-exhausted"));
      const last = partsOf(prompts[2]!).at(-1);
      assert.ok(last?.role === "user" && textOf(last).includes("límite de pasos"), "la última llamada no pide cerrar");
    }
  },
  {
    kind: "red de seguridad",
    name: "al agotar los pasos, el estudiante no lee la salida cruda de una tool",
    run: async () => {
      const { result } = await run([[call("cli", { input: "materials list" })]], { maxSteps: 2 });
      assert.ok(!result.output.includes("No PDF materials found"), `el estudiante recibe: ${result.output}`);
    }
  }
];

console.log("harness.session (modelo guionizado, sin API key)");

let failures = 0;
for (const check of checks) {
  try {
    await check.run();
    console.log(`  ✓ [${check.kind}] ${check.name}`);
  } catch (error) {
    failures++;
    console.log(`  ✗ [${check.kind}] ${check.name}`);
    console.log(`      ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

console.log(`\n  ${checks.length - failures} de ${checks.length} pasan`);
if (failures > 0) {
  process.exitCode = 1;
}
