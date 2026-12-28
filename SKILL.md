---
name: slidecraft
description: >-
  Author polished PowerPoint (.pptx) decks from Markdown via SlideCraft's MCP server. Use when the
  user wants slides built or edited from text with a template's fonts, colours and layouts preserved.
  You write Markdown and pick diagram types; the deterministic engine fills the template, keeps every
  slide on-budget and exports native (editable) PPTX shapes.
---

# SlideCraft — authoring skill (bootstrap-first)

The server speaks the full contract itself (tool descriptions + `bootstrap`); this file is only the order of operations.

1. **Connect**: register `slidecraft serve` (stdio) once; prefer `--root <dir>` so files stay on the user's machine.
2. **Bootstrap**: call `bootstrap` once, before a deck is open: template list, diagram type menu, page patterns, shared notes.
   Once a deck is open, call `get_authoring_guide` once (this template's layouts, Markdown rules, budget, review rules, result
   contract) and never `bootstrap` again. Pull one type's syntax with `get_diagram_guide(type)` only when you place it.
   What you read stays in the conversation: never re-read the same thing.
3. **Start a deck**: `list_templates` → `use_template(id, markdown?)`; or `new_project(templateBase64 |
   templatePath, markdown?)` when the user supplies a `.pptx`; or `create_template(spec)` → `use_template(templateId)`.
4. **Author**: for report pages pick a pattern first (`get_slide_pattern()` = menu, `(id)` = Markdown to fill in); `set_slide_markdown(index, md)` per slide (figures preserved); `set_slide_diagram(index, source,
   format)` for figures; `insert_slide` / `delete_slide` / `move_slide` / `duplicate_slide` for structure.
   `set_deck_markdown` only for the first draft (whole-deck replace, drops figures).
5. **Fix by diagnosis, not by eye**: an edit answers with the must-fix issues you have not been told yet; fix them as you go. `convert_bullets_to_table(index)` turns key-value bullets into a table.
   No slide is ever split for you: text that does not fit is a warning. Shorten it, change the arrangement or divide the slide yourself,
   whichever suits the content (`split_overflowing_slides` cuts every overflowing slide mechanically). An issue is sent once: `still` names the ones you have read that remain on the slide you touched, `otherIssues` counts the rest. Leaving one on purpose is fine. When the deck is done, call `get_deck_issues` ONCE for the full list: fix `warn`, look at `info`, and do not call it after every edit. The diagnostics are never-silent
   (overflow, collisions, unbound content and unknown layout pins all surface): do NOT screenshot each round.
6. **Look once**: when no `warn` you mean to fix is left, do ONE visual pass — `get_deck_image()` (whole deck, one labeled sheet;
   `get_deck_html()` without a browser), `get_slide_image(index)` only to zoom in; after a fix, `get_deck_image({onlyChanged:true})` (changed slides only). Then stop.
7. **Ship**: `validate_deck` (export gate) → `export_pptx`. It writes a file (Documents/SlideCraft, or `--root`): tell the user the `file` path.

**Success / failure**: a call succeeded iff its result has neither `ok:false` nor `isError`.
`{ok:false, error, code}` is a modelled refusal (a normal result): read `error`, fix, retry.

**You never touch bytes** (cloud AI × desktop app): with `--root`, templates come from `list_templates` /
`use_template` or a bare `templatePath`; outputs are written by `export_pptx` / `save_project`. Tell the user the
returned `{path}` — never `cp`, stage or re-encode files yourself. base64 and `path` / `filename` never mix in one call.

Human reference (tool table, envelope spec, `--root` round-trip, `get_slide_image` browser setup):
[docs/mcp-server.md](docs/mcp-server.md).
