export type AgentMessage =
  | UserMessage
  | AssistantMessage
  | ToolCallMessage
  | ToolResultMessage;

export interface UserMessage {
  readonly role: "user";
  readonly content: string;
}

export interface AssistantMessage {
  readonly role: "assistant";
  readonly content: string;
}

/**
 * A tool call the model made and the harness executed.
 *
 * `id` pairs the call with its result when the history is rendered back to the
 * model as native tool parts. `signature` is the opaque thought signature some
 * Gemini models attach to a function call and expect to receive back with it.
 * Both are optional so histories stored before they existed still load: the
 * renderer derives an id by position when one is missing.
 */
export interface ToolCallMessage {
  readonly role: "tool-call";
  readonly name: string;
  readonly input: unknown;
  readonly id?: string | undefined;
  readonly signature?: string | undefined;
}

export interface ToolResultMessage {
  readonly role: "tool-result";
  readonly name: string;
  readonly result: unknown;
  readonly isFailure: boolean;
  readonly id?: string | undefined;
}

export const AgentMessage = {
  user: (content: string): UserMessage => ({
    role: "user",
    content
  }),
  assistant: (content: string): AssistantMessage => ({
    role: "assistant",
    content
  }),
  toolCall: (name: string, input: unknown, extra: { readonly id?: string | undefined; readonly signature?: string | undefined } = {}): ToolCallMessage => ({
    role: "tool-call",
    name,
    input,
    ...(extra.id === undefined ? {} : { id: extra.id }),
    ...(extra.signature === undefined ? {} : { signature: extra.signature })
  }),
  toolResult: (name: string, result: unknown, isFailure: boolean, id?: string): ToolResultMessage => ({
    role: "tool-result",
    name,
    result,
    isFailure,
    ...(id === undefined ? {} : { id })
  })
};
