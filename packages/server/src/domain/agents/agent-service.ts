import type { AgentMessage } from "@proxus/shared";
import { Context, Data, Effect, Stream } from "effect";

export type AgentTool = "web-search";

export interface AgentRequest {
  readonly input: string;
  readonly messages?: readonly AgentMessage[];
  readonly instructions?: string;
  readonly tools?: readonly AgentTool[];
}

export interface AgentResponse {
  readonly output: string;
  readonly newMessages: readonly AgentMessage[];
  readonly messages: readonly AgentMessage[];
}

export class AgentExecutionError extends Data.TaggedError("AgentExecutionError")<{
  readonly cause: unknown;
}> {
  /** Returns the stable public message without exposing the provider failure stored in `cause`. */
  override get message(): string {
    return "The AI agent is unavailable.";
  }
}

export interface AgentService {
  readonly run: (
    request: AgentRequest
  ) => Effect.Effect<AgentResponse, AgentExecutionError>;
  readonly stream: (
    request: AgentRequest
  ) => Stream.Stream<AgentMessage, AgentExecutionError>;
}

export const AgentService = Context.Service<AgentService>(
  "@proxus/server/agents/AgentService"
);
