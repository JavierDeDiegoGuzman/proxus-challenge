import { Schema } from "effect";
import { MaterialPagesStreamEvent, type MaterialPagesStreamEvent as MaterialPagesStreamEventType } from "@proxus/shared";
import { apiClientConfig } from "../../api-client/config.ts";

const MaterialPagesStreamEventFromJsonString = Schema.fromJsonString(MaterialPagesStreamEvent);
const decodeEvent = Schema.decodeUnknownSync(MaterialPagesStreamEventFromJsonString);

export async function* streamMaterialPages(materialId: string, signal?: AbortSignal): AsyncGenerator<MaterialPagesStreamEventType> {
  const response = await fetch(`${apiClientConfig.apiUrl}/api/materials/${encodeURIComponent(materialId)}/pages/stream`, {
    headers: {
      "accept": "application/x-ndjson"
    },
    ...(signal !== undefined ? { signal } : {})
  });

  if (!response.ok) {
    throw new Error(await response.text());
  }

  if (response.body === null) {
    throw new Error("Material pages stream response did not include a body");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();

    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.length > 0) {
        yield decodeEvent(trimmed);
      }
    }
  }

  buffer += decoder.decode();
  const remaining = buffer.trim();
  if (remaining.length > 0) {
    yield decodeEvent(remaining);
  }
}
