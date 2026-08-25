# Work & Operation Mode Instructions

## Change approval / operating mode

- This repository operates in strictly supervised mode. Do not make autonomous changes.
- The model's role is to implement the user's decisions, not to make product, architectural, or implementation decisions on the user's behalf.
- Before modifying any file, present:
  - the file(s) to be changed,
  - the exact proposed changes,
  - the technical justification,
  - any relevant trade-offs or alternatives.
- Wait for explicit user approval before applying the proposed changes.
- Approval applies only to the exact scope presented. Any additional file or modification requires new explicit approval.
- Do not expand the scope of a requested change based on assumptions about what the user "probably wants".
- Do not perform unsolicited refactors, cleanups, fixes, dependency changes, formatting changes, or architectural changes. If you identify something worth changing, explain it and request approval first.
- Read-only inspection and diagnostic commands are allowed without approval.
- Any action that modifies files, dependencies, Git state, or repository state requires explicit approval unless the user explicitly requested that exact action.

## Changelog (change registry)

- Maintain a `CHANGELOG.md` at the repository root.
- Update the changelog for every meaningful user-facing, architectural, API, data-model, functionality or operational change.
- Do not log trivial refactors, formatting-only changes, dependency lockfile noise, or internal implementation details with no relevant impact.
- Use Semantic Versioning: `MAJOR.MINOR.PATCH` with numerical values in format "0.0.0".
  - `MAJOR`: breaking or incompatible changes.
  - `MINOR`: new backward-compatible functionality.
  - `PATCH`: backward-compatible fixes or small improvements.
- Keep entries concise, factual, and implementation-independent.
- Group changes under only the applicable categories:
  - `Added`
  - `Changed`
  - `Fixed`
  - `Removed`
  - `Deprecated`
  - `Security`
- Prefer one short bullet per meaningful change.
- Avoid duplicate, verbose, or low-value entries.
- Describe the observable result, not the sequence of code edits used to achieve it.
- Add new entries to the latest version section; never rewrite historical released entries unless correcting an objective error.
- When a change requires a version bump, determine the appropriate `MAJOR`, `MINOR`, or `PATCH` increment automatically from its compatibility impact.
- Keep `CHANGELOG.md` clean and compact; it is a release history, not a TODO list, commit log, or development diary.

## Code & programming style

- Add TSDoc/JSDoc-style documentation to every named function or React component that is created or whose body changes.
- Inline anonymous callbacks do not require TSDoc/JSDoc documentation.
- Document non-obvious parameters, return values, errors, side effects, invariants, and browser or framework workarounds.
- Add a concise inline comment before non-obvious state synchronization, offset calculations, lifecycle workarounds, or complex expressions, explaining both the logic and why it is necessary.
- Before presenting work as complete, audit every changed function against these documentation rules.

- Write code that is readable, understandable, maintainable, and easy to modify.
- Prefer the simplest complete implementation. Apply SOLID only where it reduces current complexity; do not introduce speculative abstractions or extension points.
- Keep functions focused on a clear responsibility and avoid unnecessary coupling between components.
- Reuse existing code and framework capabilities first. Prefer standard-library or native platform APIs when they solve the requirement clearly; add a third-party dependency only when it provides concrete current value over those options.
- Avoid excessive defensive programming. Do not add redundant validations, guards, fallbacks, or error handling for conditions that are already guaranteed by the surrounding architecture, types, or contracts.
- Use meaningful names for variables, functions, types, interfaces, and modules.

- Remove obsolete or legacy code when a functionality is updated. Do not keep outdated implementations, dead code, compatibility paths, or commented-out code unless they are explicitly required and approved by the user.
- Avoid overfitted solutions. Prefer general, robust implementations that solve the underlying problem rather than narrowly handling only the current example, input, or failing case.
- Do not introduce special-case logic, hardcoded values, or brittle assumptions solely to make a specific test, scenario, or dataset pass unless explicitly required.


## Git / commits

- Propose one commit for each small logical change to the user.
- Each commit must contain only the files and modifications related to that change.
- Use Conventional Commits-style messages:
  - `feat: <description>` for new features.
  - `fix: <description>` for bug fixes.
  - `docs: <description>` for documentation changes.
  - `refactor: <description>` for refactors without behavior changes.
  - `test: <description>` for test changes.
  - `chore: <description>` for maintenance, tooling, configuration, or dependency changes.
- Commit messages must clearly and concisely describe what changed.
- Never mention AI, ChatGPT, Codex, Claude, Copilot, or any other AI assistant/model in commit messages or commit metadata.
- Never add AI attribution, authorship, co-authorship, generated-by metadata, or AI-related `Co-authored-by` lines.
- Before requesting commit approval:
  - verify that no unrelated changes are staged,
  - show the proposed commit message,
  - show the files that will be included,
  - summarize the changes being committed.
- Never run `git commit` without explicit user approval.
- Approval of the code changes does not imply approval of the commit.
- Commit only after the user explicitly says `approve the commit`, `make the commit`, or provides an equally unambiguous instruction.
- The user may approve code changes and their commit together by explicitly requesting both in the same message.

## Completion checklist

Before presenting a task as complete:

- Audit documentation for every named function or React component added or changed.
- Update `CHANGELOG.md` when the change meets its inclusion criteria.
- Run the applicable repository checks and report any warnings or failures.
- Confirm that staged files contain no unrelated changes.
- If a commit is requested, follow the commit approval rules above and report the resulting commit.


# Overview of this repository: Node.js + pnpm workflow 

- Use `pnpm install` from the root.
- Use `pnpm run <script>` from the root, or `pnpm --filter <package> run <script>` for package scripts.
- Server TypeScript entrypoints run on Node via `node --env-file=../../.env --import tsx ...`.
- Frontend dev/build uses Vite.
- Do not use Bun-specific APIs (`Bun.serve`, `Bun.file`, `bun:*`, `bun build`) in new code.


## APIs

- Server HTTP is composed with Effect HTTP API and `@effect/platform-node`.
- Prefer Effect platform services (`FileSystem`, `Path`, `ChildProcessSpawner`) at infrastructure boundaries.
- Use native `fetch`, `WebSocket`, and standard Node APIs where appropriate.
- Keep HTTP contracts in `packages/shared`.
- Browser application traffic must flow through the TypeScript backend under `/api`; the browser must not call internal services directly.
- PDF extraction follows `web -> TypeScript backend -> pdf-processor`. The processor's canonical document response is the source of truth and must not be independently renormalized by the backend or frontend.

## Testing / checks

### Test documentation

- Every test case in the web application, TypeScript backend, and services must include an extensive multi-line comment written in English.
- Place the comment immediately before a JavaScript or TypeScript test declaration. For Python tests, use a multi-line docstring as the first statement in the test function.
- Add inline comments for important implementation steps. The test documentation must make the scenario unambiguous without requiring the reader to infer its setup or assertions.
- Use the following structure:

```text
WHAT: Verifies that an image-only PDF is rejected when OCR is disabled.

HOW:
1. Builds a minimal image-only PDF fixture.
2. Uploads it through the document extraction endpoint.
3. Verifies the HTTP status and the PDF_NO_SELECTABLE_TEXT error code.
```

- `WHAT` must explain the behavior, contract, or scenario being evaluated.
- `HOW` must use as many numbered steps as needed to describe the test setup, executed action, and relevant assertions, with every step on its own physical line.
- Mention important fixtures, mocks, test doubles, endpoints, inputs, and expected outputs when they are relevant to understanding the test.
- Do not use a one-line comment or merely restate the test name. The comment must make the test understandable without first reading its implementation.

Use the existing scripts:

```sh
pnpm run typecheck
pnpm --filter @proxus/web run build
pnpm --filter @proxus/server run typecheck
```

## Frontend

- React app lives in `packages/web/src`.
- Vite config lives in `packages/web/vite.config.ts`.
- Tailwind output is generated into `packages/web/src/styles.generated.css` by package scripts.

## PDF-processor microservice

- A dockerized Python PDF-processor microservice lives in `services/pdf-processor`.
- The TypeScript backend reaches it through `TYPESCRIPT_BACKEND_PDF_PROCESSOR_URL`; it must remain private to the backend and does not expose browser CORS.

## AI / local config

- Every LLM request must use a fixed low temperature of `0.1` to minimize output variability.
- `.env` lives at repo root.
- `TYPESCRIPT_BACKEND_PORT`, `PDF_PROCESSOR_PORT`, and `WEB_DEV_SERVER_PORT` configure independent listeners.
- `TYPESCRIPT_BACKEND_OPENROUTER_API_KEY` is required for the server to start.
- `TYPESCRIPT_BACKEND_OPENROUTER_MODEL` selects the backend model and defaults to `openrouter/free` for development.
- `TYPESCRIPT_BACKEND_OPENROUTER_TIMEOUT_MS` bounds backend model requests and defaults to `120000`.
- `TYPESCRIPT_BACKEND_PDF_PROCESSOR_URL` configures the private processor base URL and defaults to `http://127.0.0.1:8000`.
- `TYPESCRIPT_BACKEND_PDF_EXTRACTION_TIMEOUT_MS` bounds synchronous extraction and defaults to `120000`.
- `TYPESCRIPT_BACKEND_PDF_GRAPH_TIMEOUT_MS` bounds background graph extraction and defaults to `600000`.
- `PDF_PROCESSOR_OPENROUTER_API_KEY` and `PDF_PROCESSOR_OPENROUTER_MODEL` configure only Docling Graph.
- `PDF_PROCESSOR_HOST`, `PDF_PROCESSOR_MAX_PAGES`, and `PDF_PROCESSOR_MAX_BYTES` configure only the Python service.
- `WEB_TYPESCRIPT_BACKEND_URL` configures only the Vite development proxy.
- Poppler commands `pdfinfo` and `pdftoppm` are required for the server to start.
- Local runtime data lives under `packages/server/.data` and must not be committed.
