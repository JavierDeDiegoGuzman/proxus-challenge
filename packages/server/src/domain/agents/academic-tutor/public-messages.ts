import type { AgentMessage } from "@proxus/shared";
import { tokenize } from "../harness/cli.ts";
import { Effect } from "effect";

// Technical payloads can contain solutions embedded in JSON strings, errors or images.
// Send only operation metadata. Keep the original messages inside the running harness.
export const makePublicMessageProjector = () => {
  let artifactReadOrWrite = false;
  let toolFailed = false;
  return (message: AgentMessage): AgentMessage => {
    if (message.role === "user") {
      artifactReadOrWrite = false;
      toolFailed = false;
      return message;
    }
    if (message.role === "tool-call") {
      const raw =
        typeof message.input === "object" &&
        message.input !== null &&
        "input" in message.input &&
        typeof message.input.input === "string"
          ? message.input.input
          : "";
      const tokens = Effect.runSync(
        tokenize(raw).pipe(Effect.catch(() => Effect.succeed([] as readonly string[]))),
      );
      const operation = tokens.slice(0, 2).join(" ");
      if (tokens[0] === "artifacts" && ["create", "show"].includes(tokens[1] ?? ""))
        artifactReadOrWrite = true;
      return { ...message, input: { input: operation } };
    }
    if (message.role === "tool-result") {
      toolFailed ||= message.isFailure;
      return {
        ...message,
        result: message.isFailure
          ? "La herramienta no ha podido completar la operación."
          : "Operación realizada.",
      };
    }
    if (message.role === "assistant" && artifactReadOrWrite) {
      return {
        ...message,
        content: toolFailed
          ? "Una operación del ejercicio ha fallado. Revisa los ejercicios disponibles o vuelve a intentarlo."
          : "Puedes abrir el ejercicio desde la lista lateral. Las correcciones se muestran después de enviar tus respuestas.",
      };
    }
    return message;
  };
};
