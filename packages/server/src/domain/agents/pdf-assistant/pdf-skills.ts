import type {
  AgentMessage,
  CanonicalDocument,
  KnowledgeGraph
} from "@proxus/shared";
import { Data, Effect } from "effect";
import { Eta } from "eta";
import { fileURLToPath } from "node:url";
import type { AgentRequest } from "../agent-service.ts";
import {
  formatPdfPages,
  type PdfSelectionContext
} from "./pdf-context.ts";

const promptRenderer = new Eta({
  views: fileURLToPath(new URL("./prompts/", import.meta.url)),
  autoEscape: false,
  cache: true
});

export class PdfPromptRenderError extends Data.TaggedError("PdfPromptRenderError")<{
  readonly reason: unknown;
}> {}

/** Renders one repository-owned Eta prompt and maps template failures to a typed domain error. */
function renderPrompt(
  template: string,
  context: object
): Effect.Effect<string, PdfPromptRenderError> {
  return Effect.try({
    try: () => promptRenderer.render(template, context),
    catch: (reason) => new PdfPromptRenderError({ reason })
  });
}

/** Builds the tool-free summarize request with a precomputed maximum output word count. */
export function summarizeSkill(
  document: CanonicalDocument,
  context: PdfSelectionContext
): Effect.Effect<AgentRequest, PdfPromptRenderError> {
  const maximumSummaryWords = Math.floor(context.selectionWordCount / 2);
  return renderPrompt("./summarize", {
    selection: context.selection,
    pdfContext: formatPdfPages(document, context.contextPages),
    maximumSummaryWords
  }).pipe(Effect.map((instructions) => ({
    input: "Summarize the selected PDF passage.",
    instructions
  })));
}

/** Builds the tool-free simplify request with only the deterministic local page context. */
export function simplifySkill(
  document: CanonicalDocument,
  context: PdfSelectionContext
): Effect.Effect<AgentRequest, PdfPromptRenderError> {
  return renderPrompt("./simplify", {
    selection: context.selection,
    pdfContext: formatPdfPages(document, context.contextPages)
  }).pipe(Effect.map((instructions) => ({
    input: "Simplify the selected PDF passage.",
    instructions
  })));
}

/** Builds the expand request with the complete bounded PDF and optional server-side web search. */
export function expandSkill(
  document: CanonicalDocument,
  context: PdfSelectionContext
): Effect.Effect<AgentRequest, PdfPromptRenderError> {
  return renderPrompt("./expand", {
    selection: context.selection,
    pdfDocument: formatPdfPages(document, document.pages)
  }).pipe(Effect.map((instructions) => ({
    input: "Expand the selected PDF passage.",
    instructions,
    tools: ["web-search" as const]
  })));
}

/**
 * Builds PDF-grounded chat with optional secondary graph context and scoped web search.
 *
 * @param graph - Complete ready graph only in Graph mode; undefined in Text mode or on graph failure.
 */
export function chatSkill(
  document: CanonicalDocument,
  messages: readonly AgentMessage[],
  input: string,
  graph: KnowledgeGraph | undefined
): Effect.Effect<AgentRequest, PdfPromptRenderError> {
  return renderPrompt("./chat", {
    pdfDocument: formatPdfPages(document, document.pages),
    knowledgeGraph: graph === undefined ? undefined : JSON.stringify(graph)
  }).pipe(Effect.map((instructions) => ({
    input,
    messages,
    instructions,
    tools: ["web-search" as const]
  })));
}
