# OpenRouter Agent Implementation Instructions

These instructions apply to server-side AI agent and OpenRouter work routed here by `packages/server/AGENTS.md`. They extend the repository-root and server instructions.

## Scope and current state

- OpenRouter is the canonical LLM gateway for server-side agents.
- The supported PDF assistant path depends on the provider-neutral `AgentService` domain contract.
- `OpenRouterAgentService` implements that contract with `@openrouter/agent` under `src/infra/agents`.
- Effect owns dependency injection, configuration, typed errors, lifecycle, cancellation, and streaming composition.
- The implemented PDF assistant runtime is specified separately in `pdf-assistant.md` and grants web search only to `expand` and `chat`.

The supported dependency flow is:

```text
HTTP / application
      -> domain AgentService
      -> infra OpenRouterAgentService
      -> @openrouter/agent
      -> OpenRouter
```

Do not introduce Mastra, LangChain, LangGraph, Vercel AI SDK, or another agent framework unless an approved requirement demonstrates a concrete capability gap in this stack.

## `AgentService` boundary

- Keep the provider-neutral `AgentService` contract under `src/domain/agents`.
- Keep the OpenRouter implementation under `src/infra/agents`.
- Application services, HTTP handlers, and domain modules must depend on `AgentService`, not on OpenRouter SDK types.
- Do not expose the raw OpenRouter client or SDK request, response, state, or stream types through domain or shared contracts.
- Keep inputs, outputs, conversation messages, and stream events provider-neutral.
- Convert Promise and async-iterator behavior into Effect inside the infrastructure adapter.
- Convert SDK failures into explicit typed Effect errors; never turn an infrastructure failure into successful assistant text.
- Preserve Effect interruption and request cancellation when bridging SDK execution and streams.

Prefer the minimum structure needed for this boundary:

```text
src/domain/agents/
  agent-service.ts

src/infra/agents/
  openrouter-agent-service.ts
  openrouter-config.ts
```

Do not add repositories, factories, interfaces, or wrappers around this integration without concrete composition or testing value.

## Configuration

Use Effect `Config` for all OpenRouter settings:

```text
TYPESCRIPT_BACKEND_OPENROUTER_API_KEY
TYPESCRIPT_BACKEND_OPENROUTER_MODEL
TYPESCRIPT_BACKEND_OPENROUTER_REASONING_EFFORT
TYPESCRIPT_BACKEND_OPENROUTER_TIMEOUT_MS
```

- Read `TYPESCRIPT_BACKEND_OPENROUTER_API_KEY` as a redacted value and never log it.
- Keep the selected model configurable through `TYPESCRIPT_BACKEND_OPENROUTER_MODEL`.
- Configure model reasoning through `TYPESCRIPT_BACKEND_OPENROUTER_REASONING_EFFORT`, defaulting
  to `medium`.
- `openrouter/free` is acceptable as the development default; production must select an explicit pinned model from representative evaluations.
- Bound every request with `TYPESCRIPT_BACKEND_OPENROUTER_TIMEOUT_MS`, defaulting to `120000`.
- Do not hardcode provider configuration in domain or application code.
- Changing the model or timeout must not require changes outside the OpenRouter infrastructure boundary.

## Streaming and state

- Preserve end-to-end streaming instead of buffering the complete response.
- Convert the SDK text stream into an Effect `Stream` inside `OpenRouterAgentService`.
- Emit provider-neutral conversation messages through the existing HTTP contract.
- Keep conversation history as user and assistant messages; do not persist opaque SDK state.
- Translate domain history into SDK input only inside the adapter.
- Release and cancel the SDK request when stream consumption completes, fails, times out, or is interrupted.

## Current runtime and scoped tool approval

Do **not** implement, register, or configure tools outside the PDF assistant exception below. Prohibited capabilities include:

```text
application tools
unapproved OpenRouter server tools
openrouter:web_fetch
unapproved search-engine configuration
RAG tools
PDF tools
knowledge-graph tools
tool approval / HITL
tool-specific schemas
```

The only approved tool is OpenRouter server-side web search using the Perplexity engine for the PDF assistant `expand` and `chat` skills. Search-engine selection remains independent from model selection. `summarize` and `simplify` remain tool-free.

## Schema policy

- Effect Schema remains the canonical schema system for application and domain code.
- Do not introduce Zod into domain models or replace existing Effect Schema definitions.
- The current OpenRouter server-side web-search tool requires no Zod dependency.
- If a later approved client-executed tool requires Zod, confine it to the OpenRouter infrastructure/tool adapter.

## Server-tool compatibility

For the implemented PDF assistant web search or another separately approved server tool:

- prefer OpenRouter server tools over recreating equivalent provider functionality locally;
- use the current OpenRouter server-tool API rather than deprecated web plugins or model suffixes;
- keep search-engine and source-policy configuration outside domain logic;
- configure the approved PDF assistant web search with Perplexity at the OpenRouter infrastructure boundary;
- keep model selection independent from search-engine selection;
- add only the schemas and dependencies required by implemented tools.

Do not add any further capabilities pre-emptively.

## Execution limits and errors

- Every request must respect application cancellation and a bounded timeout.
- Use native runtime stop mechanisms if multi-step execution is introduced later.
- Do not add retries, queues, caches, cost budgets, or tool budgets without an approved requirement.
- Keep limits centralized and configurable; do not scatter magic numbers.
- Keep public failure messages generic and preserve the provider cause only in the typed infrastructure error.
- Let recoverable tool failures return to the model so feature prompts can provide a non-technical fallback. Treat a complete model or provider failure as a typed infrastructure error and expose only the stable generic user message.

## Dependency rules

The only production import of `@openrouter/agent` belongs in the OpenRouter infrastructure adapter. Focused infrastructure tests may import SDK types to create deterministic test doubles.

Architectural violations include:

- importing `@openrouter/agent` from application, transport, domain, shared, or frontend code;
- constructing OpenRouter clients outside the infrastructure adapter;
- making domain or shared types depend on OpenRouter SDK types;
- calling OpenRouter directly from the frontend;
- adding a second agent framework for behavior already covered by Effect or `@openrouter/agent`.

## Tests and completion

Validate at minimum:

- configuration is read through Effect `Config` and secrets remain redacted;
- `AgentService` executes a basic request through the OpenRouter adapter;
- SDK failures use the typed Effect failure channel;
- streaming produces the provider-neutral application contract;
- timeout and cancellation behavior remain bounded;
- application and domain modules contain no OpenRouter SDK types;
- tool-free PDF skills remain tool-free and no unapproved tools were introduced.
- only PDF `expand` and `chat` requests translate the provider-neutral `web-search` capability into Perplexity-backed `openrouter:web_search`.
- complete model failures become stable public assistant-unavailable errors without provider diagnostics.

Run:

```bash
pnpm --filter @proxus/server run test:openrouter-agent
pnpm --filter @proxus/server run typecheck
```

Follow the root test-documentation rules for every new or changed test.
