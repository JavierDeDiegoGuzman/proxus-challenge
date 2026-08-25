# Changelog

## 4.1.0 - 2026-08-25

### Added

- Added progressive knowledge-graph overview and focused concept exploration.

### Changed

- Reduced graph clutter by revealing relationship labels and node details only during interaction.

### Removed

- Removed the three pre-created example projects so new sessions start with an empty project list.

## 4.0.1 - 2026-08-25

### Fixed

- Prevented long PDF graph generation from exhausting provider request budgets or losing structured output to excessive reasoning.
- Resumed interrupted graph generation when persisted analysis survives a backend restart.

## 4.0.0 - 2026-08-25

### Removed

- Removed the unused standalone tutor API and browser client in favor of the PDF assistant.

## 3.4.1 - 2026-08-25

### Changed

- Made knowledge-graph status reads side-effect free so generation starts only after upload or explicit retry.

### Fixed

- Honored the configured graph timeout beyond the HTTP client's implicit five-minute limit.

## 3.4.0 - 2026-08-25

### Added

- Added pointer and keyboard repositioning for graph nodes with live edge updates.

### Fixed

- Enforced the exact one-third Chat and two-thirds Graph desktop layout.

## 3.3.0 - 2026-08-25

### Changed

- Generated comprehensive study relationships after node extraction and rejected disconnected or duplicate graph output.

### Fixed

- Prevented document-wide relationship synthesis from being truncated by the graph library's generic output limit.

## 3.2.3 - 2026-08-25

### Fixed

- Stopped graph extraction when its backend request is cancelled or times out.

## 3.2.2 - 2026-08-25

### Fixed

- Allowed generated graph entity models to validate independently during dense extraction.

## 3.2.1 - 2026-08-25

### Fixed

- Made knowledge-graph structured outputs compatible with strict OpenRouter providers.

## 3.2.0 - 2026-08-25

### Added

- Added independent reasoning-effort configuration for backend and PDF graph model requests.

### Changed

- Switched PDF knowledge-graph generation to chunked dense extraction.

## 3.1.3 - 2026-08-25

### Changed

- Reduced LLM output variability by applying a low temperature to every model request.

### Fixed

- Allowed the unprivileged PDF processor to cache required model artifacts.
- Centered the Text/Graph selector across the workspace header.

## 3.1.2 - 2026-08-24

### Fixed

- Isolated TypeScript backend, web, and PDF processor runtime configuration with explicit environment-variable names.

## 3.1.1 - 2026-08-24

### Fixed

- Emphasized structured PDF headings with a consistent bold weight.

## 3.1.0 - 2026-08-24

### Added

- Added asynchronous PDF knowledge graphs with fixed entity categories, document-specific relationships, filtering, and node inspection.
- Added a Text/Graph workspace switch with a dedicated chat-and-graph study layout.

### Changed

- Included knowledge-graph context in PDF chat only while the Graph workspace is active.

## 3.0.0 - 2026-08-24

### Added

- Added structured PDF reading for headings, lists, tables, code, and formulas while preserving selectable highlights.

### Changed

- Moved PDF rendering, selections, and assistant passages to one canonical UTF-16 document representation.

## 2.6.0 - 2026-08-24

### Added

- Added page-and-passage citations and relevance gating that declines unrelated PDF chat questions without web search.

### Changed

- Made PDF assistant responses follow the language of the current question or selected passage.

## 2.5.0 - 2026-08-24

### Added

- Added safe Markdown rendering for PDF chat, generated notes, and editable manual-note previews.

### Changed

- Increased the maximum PDF note selection from 100 to 250 words.

## 2.4.1 - 2026-08-24

### Changed

- Limited PDF expansion responses to 300 words and PDF chat responses to 200 words.
- Routed PDF assistant web search through Perplexity with explicit source disclosure, bibliographies, and non-technical search-failure messaging.

## 2.4.0 - 2026-08-24

### Added

- Added streaming PDF summarize, simplify, expand, and grounded chat workflows.
- Added canonical-document persistence using stable content-hash references.
- Added scoped web search for PDF expansion and chat when document context is insufficient.

### Changed

- Connected generated notes and PDF chat to cumulative backend streaming responses.

## 2.3.1 - 2026-08-24

### Changed

- Required PDF note selections to contain between 15 and 100 words.

## 2.3.0 - 2026-08-24

### Removed

- Removed the obsolete custom agent harness, standalone demos, tools, session persistence, and eval runtime.

## 2.2.0 - 2026-08-23

### Added

- Added bounded, cancellable streaming for backend tutor responses.

### Changed

- Moved tutor model execution to the OpenRouter agent runtime while preserving existing chat contracts.

## 2.1.1 - 2026-08-23

### Changed

- Standardized test documentation across web, backend, and services with explicit WHAT and step-by-step HOW descriptions.

## 2.1.0 - 2026-08-23

### Added

- Added a backend document extraction endpoint backed by the private PDF processor.

### Changed

- Routed PDF uploads through canonical server-side extraction and displayed the result as separate numbered pages.

### Removed

- Removed browser-side PDF parsing and its PDF.js dependency.

## 2.0.0 - 2026-08-22

### Added

- Added a containerized PDF processor that returns normalized page text with stable UTF-16 offsets.

## 1.3.0 - 2026-08-22

### Changed

- Routed AI model access through OpenRouter with free inference by default and configurable model selection.

### Removed

- Removed the direct Google Gemini integration and its API key requirement.

## 1.2.1 - 2026-08-22

### Added

- Made note titles editable while preserving each note's original action.

### Changed

- Made `Enter` send chat messages while retaining `Shift+Enter` for line breaks.

## 1.2.0 - 2026-08-22

### Added

- Added manual notes that remain editable and associated with selected PDF text.

### Changed

- Opened Chat and Notes automatically while closing project navigation after a successful PDF upload.
- Made new highlights provisional until a note action confirms them.

### Removed

- Removed the divider above the PDF chat composer.

## 1.1.2 - 2026-08-22

### Changed

- Made the PDF selection controls floating, draggable, and visually distinct while simplifying the Chat and Notes headers.
- Renamed the PDF chat panel to `Chatea con ProxIA`.

## 1.1.1 - 2026-08-21

### Changed

- Made the highlight palette persistent and applied the selected color automatically when text selection finishes.

### Fixed

- Replaced the mocked page total with the uploaded PDF's page count and rejected documents over 20 pages with a floating error.
- Restored the original project-list appearance and kept selection controls centered in every state.

## 1.1.0 - 2026-08-21

### Changed

- Simplified the workspace chrome and made each PDF note independently expandable.
- Linked notes to their highlighted text for direct navigation and synchronized deletion.
- Added a shared document header and visually separated project navigation from the study workspace.
- Made PDF selection counts live and preserved panel visibility across sidebar use.

### Fixed

- Prevented the Notes panel control from covering the PDF scrollbar.

## 1.0.0 - 2026-08-21

### Added

- Added a responsive project workspace for uploading and reading selectable PDF text.
- Added text highlights, action-based notes, and a project-scoped study chat.
- Added collapsible Chat and Notes panels with expanded and compact note views.
