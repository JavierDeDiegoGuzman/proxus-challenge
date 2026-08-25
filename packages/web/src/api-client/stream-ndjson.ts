import { apiClientConfig } from "./config.ts";

export class StreamRequestError extends Error {
  override readonly name = "StreamRequestError";
}

interface StreamNdjsonOptions<A> {
  readonly path: string;
  readonly payload: unknown;
  readonly decode: (line: string) => A;
  readonly signal?: AbortSignal | undefined;
  readonly fetchImplementation?: typeof fetch | undefined;
}

/** Reads a safe backend message from a non-successful streaming response. */
async function responseError(response: Response): Promise<StreamRequestError> {
  const body = await response.text();
  try {
    const parsed = JSON.parse(body) as { readonly message?: unknown };
    if (typeof parsed.message === "string") {
      return new StreamRequestError(parsed.message);
    }
  } catch {
    // A non-JSON proxy or transport response must not be surfaced as trusted application copy.
  }
  return new StreamRequestError("The AI assistant request failed. Please try again.");
}

/**
 * Streams and decodes newline-delimited JSON records from one backend endpoint.
 *
 * @param options - Endpoint, request payload, schema decoder, cancellation signal, and optional test fetch.
 */
export async function* streamNdjson<A>(
  options: StreamNdjsonOptions<A>
): AsyncGenerator<A> {
  const request = options.fetchImplementation ?? globalThis.fetch;
  const response = await request(`${apiClientConfig.apiUrl}${options.path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "accept": "application/x-ndjson"
    },
    body: JSON.stringify(options.payload),
    ...(options.signal === undefined ? {} : { signal: options.signal })
  });

  if (!response.ok) {
    throw await responseError(response);
  }
  if (response.body === null) {
    throw new StreamRequestError("The AI assistant returned an empty stream. Please try again.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let complete = false;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        complete = true;
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.length > 0) {
          yield options.decode(trimmed);
        }
      }
    }

    buffer += decoder.decode();
    const remaining = buffer.trim();
    if (remaining.length > 0) {
      yield options.decode(remaining);
    }
  } finally {
    if (!complete) {
      await reader.cancel().catch(() => undefined);
    }
  }
}
