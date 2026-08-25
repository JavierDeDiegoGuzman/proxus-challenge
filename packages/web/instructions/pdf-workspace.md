# PDF Workspace

## Projects Sidebar

The application has a collapsible sidebar on the left.

* The sidebar is opened and closed using a floating hamburger button with three horizontal bars. The workspace does not have a global toolbar.
* At the top of the sidebar, show a `New project` button.
* Below it, show the existing projects as cards.
* Do not display a subtitle below the Proxus name or a session-storage footnote.
* A maximum of 10 projects can exist.
* If the user tries to create another project when 10 already exist, show a message indicating that 10 projects already exist and that one must be deleted before creating another.

## Initial Workspace

Before a PDF has been uploaded to the active project:

* The main workspace must prominently display a PDF upload area.
* It must support the typical file drop/upload interaction.
* The upload area must be titled `Upload PDF`.
* Send exactly one selected `File` to the TypeScript backend through `POST /api/documents/extract`.
* Never call `pdf-processor` or extract PDF text inside the browser.
* PDFs may contain no more than 20 pages.
* If a PDF exceeds 20 pages, reject it and display the limit in a floating error dialog.

The backend response is the canonical document. Preserve its text, page metadata, structured blocks, table cells, and UTF-16 offsets exactly; do not renormalize content, recreate removed text copies, or insert artificial page labels.

Store the returned `contentHash` with the in-memory project. Assistant requests send this reference and selection offsets or chat history; they must not resend the canonical document.

Display structured backend error messages when available. Use a generic upload error only for unexpected client or transport failures.

## Workspace After Uploading a PDF

Once a PDF has been uploaded, the area to the right of the project sidebar is divided into three panels:

`Chat | PDF | Notes`

The default desktop proportion is:

`1 : 2 : 1`

The layout must be fully responsive.

The workspace has a shared header spanning Chat, PDF, and Notes. It displays `Reading`, the active PDF filename, and the actual page count extracted from the uploaded PDF. All three panels begin below this header.

After upload, the header also displays a two-option `Texto | Grafo` view control. Text is the
default. Keep this control centered across the complete workspace header. The backend starts graph
generation in the background immediately after extraction, so opening Graph only reads current
status and never starts an implicit duplicate job.

After a PDF finishes uploading, close the project sidebar and open both Chat and Notes.

## PDF Panel

The PDF content occupies the central panel.

* Display the canonical pages returned by the backend as vertically separated white page surfaces, like a conventional PDF viewer.
* Center `Page N` numbering at the bottom of every page surface.
* Keep page numbering outside the selectable canonical text so it never changes document offsets.
* Preserve the canonical separator between page ranges so selections and highlights continue to use document-level UTF-16 offsets.
* The text is read-only.
* The text must remain selectable, similarly to an e-reader such as Kindle.
* A valid selection contains between 15 and 250 words, inclusive.
* Keep selections shorter than 15 words available while the user is extending them, but do not highlight them or show note actions.
* Reject selections longer than 250 words and explain the allowed limit.
* The selected-word counter must react immediately to the browser selection and return to `0 words selected` when the selection is cleared or focus moves outside the PDF text.
* Keep the selected-word counter, color palette, and conditional note actions centered as a single group.
* Leave clear visual spacing between the color palette and the note actions.
* Present these controls as a floating group over the reader surface, without a divider separating them from the PDF.
* Use the primary soft background `#E8F2F1` and rounded corners so the controls remain distinct while the PDF scrolls underneath.
* Keep the current centered position as the default and allow the user to drag the group anywhere within the PDF panel without affecting its buttons.
* Support mouse, touch, and keyboard repositioning. Arrow keys move the focused group, while `Home` restores its default position.

### Structured document rendering

Treat `document.text` as the only authoritative content. Pages, blocks, and table cells contain global UTF-16 ranges and structural metadata, not independent text copies. Recover every rendered leaf with:

```ts
document.text.slice(startOffset, endOffset)
```

Render the approved block types semantically:

```text
heading   -> h1 through h6 according to its bounded level
paragraph -> p
listItem  -> ul/ol and li with native markers hidden because the canonical marker is selectable text
table     -> table, tr, th, and td with rowSpan and colSpan
code      -> pre and code
formula   -> a readable textual formula block
```

Keep the visual reading order identical to canonical block order. Do not parse Markdown, render raw HTML, infer structure from text, expose Docling types, or independently rebuild table contents. Unsupported visual assets such as pictures, bounding boxes, and pixel-perfect PDF layout remain outside this workspace until the canonical contract explicitly supports them.

Render headings, paragraphs, list items, code, formulas, and individual table cells through offset-bound text containers. Each selectable leaf must expose its canonical beginning with `data-start-offset`; highlights may split a leaf visually but must retain the original global ranges.

### Structured selection and highlights

Convert both browser `Range` boundaries to global canonical offsets using the nearest offset-bound text container and the boundary's UTF-16 position within that container. Handle boundaries placed on elements, rather than directly on text nodes, by resolving the adjacent text node in document order.

After resolving and trimming the range, derive the selected passage only with:

```ts
document.text.slice(startOffset, endOffset)
```

Do not search for selected text or calculate offsets by counting all preceding DOM text. Browser-inserted whitespace, semantic elements, repeated passages, table layout, and hidden canonical separators make those approaches ambiguous.

Selections may begin and end in different blocks, cells, or pages. The resulting global range includes any canonical block, table, row, cell, and page separators between its endpoints. Word counts, provisional highlights, notes, and assistant requests must all use the authoritative sliced passage.

Project highlights continue to store only document-level `start` and `end` offsets plus their color and note associations. When rendering, intersect each highlight with every affected block or cell and wrap only the visible intersections. A highlight that crosses structural boundaries must remain one logical highlight even when rendered as several visual marks.

The highlight palette:

* Is always visible and selectable, including when no text is selected.
* Provides four basic fluorescent colors and defaults to yellow.
* Automatically applies the selected color when the user finishes selecting text.
* Recolors the active selection immediately if the user chooses another color.

When text is selected:

* Allow the user to create a note associated with the selected text.
* More than one note may exist for the same word or selected text.
* Show the note action buttons until the user chooses an action or clicks elsewhere.
* Treat the automatic highlight as provisional until the user chooses an action.
* If the user clicks elsewhere without choosing an action, remove the provisional highlight.
* Do not create a note or run an action automatically.

The note creation interface must provide these four actions:

* `Summarize`
* `Expand`
* `Simplify`
* `Manual note`

`Summarize`, `Expand`, and `Simplify` call `POST /api/tasks` with the canonical document reference and selection offsets. The endpoint returns cumulative `output`, `error`, and `done` events as NDJSON. Create the note immediately, replace its content with every output snapshot, and expose generating and failed states without blocking other notes.

`Manual note` remains local and must not call the AI endpoint.

## Notes Panel

The Notes panel is displayed to the right of the PDF.

Notes must appear as items similar to PDF comments.

Each note contains:

* An editable title initially set to the selected action: `Summarize`, `Expand`, `Simplify`, or `Manual note`.
* Content containing the result returned by the backend.
* A delete action represented by a trash icon at the top of the note item.

Manual notes start empty and provide an editor whose content remains editable whenever the note is reopened. Render a safe Markdown preview below the editor whenever it contains text.

Generated content streams from the backend and must render as safe Markdown while incomplete snapshots arrive. Deleting a generated note, closing Notes, or switching projects must cancel its in-flight request.

Each note can be expanded or collapsed independently.

Each note is associated with its highlighted PDF text:

* Clicking an associated highlight opens the Notes panel, expands its notes, and brings the first associated note into view.
* Deleting a note removes its association from the highlight.
* If no other note shares that highlight, deleting the note also removes the highlight.
* If several notes share exactly the same highlighted text, the highlight remains until its final associated note is deleted.

## Chat Panel

The Chat panel is displayed to the left of the PDF.

* The chat allows the user to ask questions about the project's PDF.
* Backend restrictions are handled by the backend.
* Use a minimal visual style similar to ChatGPT.
* Send `contentHash`, completed provider-neutral conversation history, and the new question to `POST /api/chat`.
* Send `contextMode: "text"` while the PDF reader is active and `contextMode: "graph"` while the graph is active.
* Only Graph mode may cause the backend to add the ready graph to the LLM prompt.
* Replace the assistant placeholder with every cumulative NDJSON output snapshot and show stable failure copy for HTTP or stream errors.
* Render user and assistant messages as safe Markdown, including incomplete assistant Markdown during streaming.
* Allow one in-flight chat turn at a time and cancel it when Chat closes or the active project changes.
* The panel header is titled `Chatea con ProxIA`, without subtitles or demo labels.
* Do not display a divider above the text composer.
* Pressing `Enter` sends the current message. Pressing `Shift+Enter` inserts a line break.

The Chat and Notes headers do not display a divider below their titles.

## Graph Panel

The Graph view replaces the PDF reader and Notes area while keeping Chat visible.

* Use a desktop ratio of `1 : 2` for `Chat | Graph`.
* Keep Chat mounted and open; do not render its collapse control in Graph mode.
* Never render Notes, its reopen control, selection actions, or note creation in Graph mode.
* Preserve the previous Text-mode Chat and Notes visibility and restore it when returning to Text.
* Show pending and running states while background generation continues.
* Open the ready graph in a calm `Resumen` view containing at most 12 deterministically selected
  nodes. Prefer well-connected concepts and keep the selected overview connected whenever the
  active type filters allow it.
* Selecting a node from `Resumen` centers it and shows at most 10 of its strongest direct neighbors.
  Provide an explicit return to the overview and a `Ver todo` option for the complete graph.
* Keep relationship labels hidden by default. Reveal a label when its edge is hovered or belongs to
  the selected node, emphasize selected relationships in teal, and de-emphasize unrelated graph
  elements without removing them from the complete view.
* Keep the read-only inspector closed until a node is selected and provide an explicit close action.
* Preserve type filters, zoom controls, the legend, and the complete directed graph without changing
  the backend graph or requesting another model response.
* Allow every node to be repositioned with pointer dragging or the keyboard, update connected edges
  while it moves, and provide a way to restore the deterministic layout.
* Show a stable failed state with an explicit retry button. Retrying is the only browser action that
  may enqueue graph generation.
* The inspector is not a note: it cannot be edited, linked to highlights, or persisted separately.
* Give every fixed node type a distinct muted color and shape so meaning never depends on color alone.

On narrow screens, stack Chat and Graph vertically instead of preserving the desktop ratio.
On desktop, keep the `1 : 2` split exact without minimum column widths that distort the ratio.

## Collapsible Panels

Both Chat and Notes are collapsible.

Each panel must have a centrally positioned control that allows it to be opened or closed.

The Notes collapse control must remain fully inside the Notes panel and must not overlap the PDF scrollbar.

When both side panels are hidden, their reopen controls stay at the outer edges of the workspace: Chat beside the sidebar or left viewport edge, and Notes at the right viewport edge.

Opening the project sidebar stores the current Chat and Notes visibility, then closes both panels. Closing the sidebar restores that stored visibility. Since the sidebar is initially open, both panels begin closed and restore the default visible state when it is first closed.

The workspace layout depends on which panels are visible.

### Chat and Notes visible

Use:

`1 : 2 : 1`

```text
| Chat |      PDF      | Notes |
|  1   |       2       |   1   |
```

### Chat hidden, Notes visible

The PDF and Notes split the available workspace equally:

`1 : 1`

```text
|       PDF       |      Notes      |
|        1        |        1        |
```

### Chat visible, Notes hidden

The Chat and PDF split the available workspace equally:

`1 : 1`

```text
|      Chat       |       PDF       |
|        1        |        1        |
```

### Chat and Notes hidden

The PDF returns to the central position and occupies its original central proportion.

Keep the equivalent of the original:

`1 : 2 : 1`

with the side areas empty.

```text
| Empty |        PDF        | Empty |
|   1   |         2         |   1   |
```

## Responsive Behavior

The complete workspace must be fully responsive.

The sidebar, Chat panel, PDF panel, Notes panel, and all panel visibility states must adapt correctly to the available screen size without breaking the defined workspace behavior.
