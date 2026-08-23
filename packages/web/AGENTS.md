## UI color system for focus and low stress

- Design the interface to minimize visual stress, cognitive load, and unnecessary arousal.
- Do not assume any color inherently improves concentration; prioritize contrast, readability, low saturation, and consistent semantic use.
- Use mostly neutral surfaces: approximately 80–90% of the interface should be neutral.
- Primary color: desaturated teal `#2F6F73`.
- Secondary color: desaturated slate blue `#4F6F8F`.
- Background: `#F7FAF9`.
- Surface/cards: `#FFFFFF`.
- Primary text: `#1F2937`.
- Secondary text: `#52606D`.
- Primary soft background: `#E8F2F1`.
- Secondary soft background: `#EAF0F6`.
- Warning: muted amber `#A66A18`.
- Error: muted red `#A23B3B`.

### Color usage rules

- Use teal for primary actions, progress, active states, and important interactive elements.
- Use slate blue for secondary actions and informational elements.
- Reserve warm colors such as amber and red for warnings, errors, deadlines, or situations that genuinely require attention.
- Avoid highly saturated, neon, or visually aggressive colors as dominant UI colors.
- Avoid large colored backgrounds; prefer light neutral backgrounds with selective color cues.
- Keep color semantics consistent across the entire application.
- Do not rely on color alone to communicate state or meaning.
- Prefer light mode for content-heavy and reading-focused screens; dark mode may be offered as an optional alternative.
- All text and interactive elements must meet at least WCAG 2.2 AA contrast requirements:
  - Normal text: minimum contrast ratio `4.5:1`.
  - Relevant UI components and graphical elements: minimum `3:1`.
- Optimize for long study sessions: clarity and low visual noise take priority over decorative color variety.

# Web Instructions

This file contains only global frontend instructions and routes agents to feature-specific documentation.

## Backend boundary

Use the typed API client backed by contracts from `packages/shared` for application HTTP requests.

The browser must call only the TypeScript backend under `/api`; it must never call internal services such as `pdf-processor` directly.

## Feature instructions

Detailed requirements for each feature live under `instructions/`.

Before modifying a feature, read its corresponding instruction file and follow it as the source of truth for that feature.

### PDF Workspace

Read `instructions/pdf-workspace.md` when working on any functionality related to:

* Projects or project creation.
* Project sidebar.
* PDF upload.
* PDF visualization or text selection.
* Highlights.
* Notes.
* PDF actions: summarize, expand, or simplify.
* PDF chat.
* Workspace panels.
* Chat/notes collapse behavior.
* Responsive workspace layout.

Do not duplicate feature-specific requirements in this file. Keep detailed behavior inside the corresponding file under `instructions/`.


