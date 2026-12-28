# Changelog

Notable changes to SlideCraft. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versioning follows [Semantic Versioning](https://semver.org/) (**the 0.x line is an early release — breaking changes are possible even in MINOR versions**).

- Full change history: [CHANGELOG.md](https://github.com/zyuuryuu/slidecraft/blob/main/CHANGELOG.md)
- Comprehensive log of shipped features: [shipped.md](https://github.com/zyuuryuu/slidecraft/blob/main/docs/shipped.md)

## [Unreleased]

## [0.7.0] — 2026-12-28

A minor release centered on **working with several AI sessions at once, more chart types, charts next to number cards, form fields that follow how you wrote the body, and changing a template's colors**.

> **If you use an AI app with SlideCraft:** open documents are no longer visible to the AI automatically. Hand them over one by one from ✨ AI (see the [MCP guide](guide/mcp.md)). After updating, quit and reopen your AI app as well.
>
> Title positions in four built-in templates and chart series colors have changed. Slides with little content get wider spacing and larger diagrams. `:-:` and `--:` in a table's separator row now take effect, so tables already written with them change alignment. The `.scft` format is the same as in v0.6.0.

### Added

- **More chart types** — stacked, 100%, horizontal and waterfall bars, area, doughnut, scatter and bubble charts. Show values and totals on the bars, and keep color only on what matters (see [Diagrams](guide/diagrams.md)).
- **Export charts as PowerPoint charts** — choose "Editable charts" under PPTX in 📁 File, and the recipient can change the numbers in PowerPoint.
- **Number cards and charts on one slide** — place charts and diagrams below, beside or inside cards.
- **Edit chart numbers in the form** — change numbers and names in a grid, and add or delete items and series.
- **Table alignment and highlights** — center or right-align columns, and make a recommended column, row or cell stand out with color and lines.
- **Several AI sessions at once** — separate conversations can build separate documents side by side. When two conversations edit the same document, neither overwrites the other's changes unknowingly, and the list of AI changes shows which AI made each one.
- **Stop sharing one document** — take a single document back while the others stay shared.
- **Form fields that follow the body** — lines such as "Tanaka: schedule draft", dates with events, and numbered steps are split into a field per item. You can switch back to a single field.
- **Edit cards in the form** — choose each card's icon, color and background; add, delete and reorder cards; and set how many sit in a row.
- **Change a template's colors** — "Adjust template" can now replace accent and background colors, with a warning when text becomes hard to read.
- **Ask before closing** — closing a window or tab with unsaved changes asks whether to save, discard or cancel (also when you quit from the macOS Dock or log out).
- **A quote layout in "Executive".**

### Changed

- **🎨 Template moved from the top bar into 📁 File.** Clicking the template name above the preview opens the same window.
- **Slides with little content** — in five built-in templates (all but the handout), item spacing and diagrams grow to fit the frame. A wide diagram that would be tiny next to a short text goes below it at a larger size.
- **The AI sees only the documents you hand over.** Each permission can be revoked separately and expires 24 hours after its last use.
- **MCP calls must pass `docId`** (compatibility note) — while connected to the SlideCraft window, calls without it are refused. Use `request_document` to ask for a document.
- **Connecting an AI app** is shown as three steps: register, talk to the AI app, allow.
- **Chart series colors** now come from the template's theme.
- **Smaller images for AI visual checks**, which use fewer image tokens. Repeated checks also start faster.

### Fixed

- On Windows, the `.exe` installer now completes while an AI app is open, and it carries the SlideCraft icon.
- Claude Code is now found on PCs that only have the one inside the desktop app.
- Opening the same AI app twice no longer drops the first connection, and an AI app that quits before you press Allow is no longer refused forever.
- Two-line titles no longer overflow, `Kicker:` lines no longer touch the edge of the color band, and rounded corners match between the preview and PowerPoint.
- Text boxes in the preview now have the same inner margins as PowerPoint.
- Charts draw negative values correctly, unquoted years no longer stop the export, and pie charts in low frames keep readable text.
- Typing `---` or an unclosed ` ``` ` in the body no longer breaks the slides after it.
- With the standard Japanese PowerPoint template, bullets no longer land in the left half. Cover titles no longer disappear with some company templates.
- The review now reports text that overflows KPI, step and card frames, and numbers broken across lines.

## [0.6.0] — 2026-12-26

A minor release centered on **multiple visuals per slide, PDF and PNG export, six built-in templates (three new, three redesigned), cards and callouts inside the body, a form that edits almost everything, and working with your own AI app**.

> **macOS 12 (Monterey) or later is now required.** Mermaid diagrams need Safari 17.4 or later (macOS 14.4+, or macOS 12.7 / 13.6 with Safari updated). On macOS 11 or earlier, keep using v0.5.0 (see the [installation guide](guide/installation.md)).
>
> Decks with multiple visuals on a slide are saved in a new `.scft` format (version 2). Do not open them with v0.5.0 or earlier.
>
> The built-in Tech Report, Magazine and Handout templates were redesigned, and their layout names changed. Manuscripts that pin an old layout name fall back to automatic selection with a warning.

### Added

- **Multiple visuals per slide** — write two or more diagrams, tables, code blocks or images and each goes into its own box. Reorder or remove them from the visual list in the slide editor.
- **PDF and PNG export** — save the deck as a PDF (text stays selectable) or as a ZIP with one image per slide, from the 📁 File menu. Uses your installed Chrome or Edge.
- **Three preset templates** — "Pitch" (sales), "Executive", and "Campaign" (marketing, with full-bleed images and image grids), with sample manuscripts. Their gradients are native PowerPoint fills.
- **Layout blocks** — write a safe subset of HTML/CSS in a ` ```layout ` block to build cards, icon rows and numbered steps inside the body. They become editable PowerPoint shapes in the template's colors and fonts.
- **Red circles and boxes** — point at a table cell, a diagram node or part of an image and overlay a mark with a labeled arrow. Marks are movable shapes in PowerPoint.
- **Arranging text and visuals** — `<!-- arrange: stack -->` / `<!-- arrange: fill -->` place a diagram or table below the text or in the free space.
- **Edit almost everything in the Form view** — tables as a grid; KPI, step, card and comparison slides item by item; box names and arrow text in diagrams. Red circles and boxes, code, arrangement, section starts and speaker notes no longer need Markdown either.
- **Merged table cells** — in a Markdown table, write `<<` to merge a cell with the one on its left, or `^^` with the one above. They stay editable merged cells in PowerPoint.
- **Statement, quote and closing markers** — `<!-- statement -->` / `<!-- quote -->` place a one-line message or a quote on dedicated layouts.
- **Augment and adjust templates** — add missing column, comparison, card and KPI layouts, and scale fonts and sizes in one step (the original template is left untouched).
- **Partial AI edits** — the AI rewrites only the fields, table cells or chart values it changed.
- **Always-on collaboration host with client approval** — the app starts the host on launch and asks you to approve each new AI client.
- **Notes to the AI, and undo per AI change** — attach a request to a slide for your AI app to pick up, then review its changes in a list and revert them one by one.
- **New diagnostics** — long titles shrink to fit, and you are told when a diagram shrinks below a readable size, a diagram is malformed, or a KPI value does not fit.

### Changed

- **Redesigned Tech Report, Magazine and Handout templates** — from 13 to 31–35 layouts each. Body text is 16pt or larger except in Handout, with more line spacing.
- **Figure colors and table text** — figures without explicit colors use the template's theme colors instead of navy, and tables with few rows use body-size text.
- **Bullet-heavy slides split earlier** — the fit estimate now follows PowerPoint's indents and spacing.
- **Rebuilt ✨ AI** — SlideCraft finds the AI apps on your PC (Claude, Copilot, Cursor and more) and registers with one confirmation. Connecting happens in its own window that closes when the app connects; after that, a side column shows the AI's changes without covering the slide.
- **Start screen** — with no slides, you can choose "Create with AI", "Paste a manuscript" or "Open a file".
- **Process slides** — steps now run left to right as numbered arrows.
- **New app icon.**
- **Simpler top bar** — seven buttons; language, theme and help live under ⚙. AI settings open from "Use without an AI app" in ✨ AI.
- **Other decks stay usable during collaboration** — only the deck shared with the AI is locked.
- **Malformed AI edits are rejected without touching the slide**, and text-only edits keep the existing image.
- **Moved to Mermaid 12** (existing diagram layouts are unchanged).

### Fixed

- The MCP server could fail to connect from recent Claude Code versions.
- Exported diagrams now carry a Japanese typeface; shipped templates no longer risk PowerPoint's repair dialog; KPI tiles no longer show stray bullets.
- Figure text stays readable on dark or tinted backgrounds, edge labels no longer cover boxes or lines, and the preview matches PowerPoint for the position and size of charts, tables and KPI cards.
- Bullets, and tables that mix in long rows, no longer spill out of their box in PowerPoint. Captions in a 2×2 image grid are no longer hidden, and pie chart text stays readable in narrow boxes.
- A `Takeaway:` line no longer disappears on templates without a box for it.
- Static text in company templates (such as "Confidential" in the corner) is no longer cut off in the preview and exported HTML.
- The packaged MCP server no longer fails on every slide-image tool.

## [0.4.0] — 2026-07-20

- **Transparent template import** — a progress bar while a template is imported, then a result summary (layout count, health); expand "Details" for layout previews and the extracted fonts and colors.

## [0.3.0] — 2026-07-08

A minor release adding an **AI "remake" import** for slide masters.

### Added

- **"✨ Remake with AI" for slide masters** — a new mode where AI **re-maps** each layout of a messy (e.g. third-party) template onto clean, standard layouts on import. If it can't (or AI isn't connected), it **falls back automatically** to the existing deterministic remake, so it's never worse than before. It also shows *why* each mapping was chosen.

### Changed

- **Stronger automatic layout selection** — layouts that fit the slide's content are picked more reliably (e.g. a plain bullet list is no longer needlessly assigned to a multi-column layout).

## [0.2.2] — 2026-07-08

A patch focused on bug fixes and security hardening.

### Fixed

- **A placeholder named "Title" not receiving the slide title** — on some templates the title box didn't get the title; now it does.
- **`brew upgrade` failing with "already a Binary" on macOS** is fixed.

### Security

- Resolved dev-tooling dependency vulnerabilities (none shipped in the app).
- Added secret scanning (gitleaks) to CI to block accidentally committed credentials.

## [0.2.1] — 2026-07-07

Highlights: a Japanese/English UI toggle (i18n) and English documentation, `.scft` file association, and higher-fidelity preview rendering.

### Added

- **Japanese/English UI toggle (i18n)** — Switch the whole UI between Japanese and English from the toggle in the top-right (your choice is remembered).
- **English documentation** — This documentation site now has an English edition (switch languages from the top-right nav).
- **Associate `.scft` files with the app (open on double-click)** — Project files (`.scft`) now launch and open in SlideCraft via **double-click / "Open with"**. If the app is already running, it opens as a **new tab** without disturbing what you currently have open.
- **Surface AI-authored decks from Live MCP in a GUI background tab** — When an upstream AI creates a new deck during collaboration, it appears as a background tab in the GUI (the active view does not switch).
- **Four built-in templates** — Added "配布資料 公文書高密度 / ビジュアルデッキ マガジン / 技術報告 スタンダード水色" alongside the existing Midnight Executive. See [Templates](/en/guide/templates).
- **Higher-fidelity preview/HTML rendering** — Renders template background images and gradients, group shapes, and shapes (ellipse / arrow / custom geometry).
- **Starts empty** — Removed the default sample Markdown so you can start from a blank state.

### Changed

- **Shortened the project file extension from `.slidecraft` to `.scft`** — A shorter, easier-to-handle 4-character extension.

### Fixed

- Fixed **"+ Add slide" doing nothing on an empty deck**.
- Fixed **AI-authored decks always being named "Untitled" on the collaboration host** (now named from the first heading).

## [0.2.0] — 2026-07-07

Highlights: third-party slide master support and a bundled MCP CLI for upstream AI.

### Added

- **Bundled MCP server in the app** — The distributed installer now includes a self-contained MCP server and Node runtime. Upstream AI (Claude Code / Cursor / Claude Desktop) can drive SlideCraft **without building from source or a system Node**. On macOS, Homebrew registers `slidecraft-mcp` on your PATH (`claude mcp add slidecraft -- slidecraft-mcp`). See the [MCP guide](/en/guide/mcp).
- **Slide master Re-make (import theme only)** — A second import path that inherits only a corporate template's fonts, colors, background, and logo, then rebuilds with SlideCraft's own layouts. Coexists with faithful import. See [Templates](/en/guide/templates).
- **Render slide master logos and figures in the preview** — Template logos that were previously dropped now appear in the preview/HTML.

## [0.1.0] — 2026-07-07

First public release (early version).

### Added

- Markdown/YAML → PPTX conversion (template placeholder filling, native OOXML generation)
- Visual editor (deck = single source of truth) plus [two-stage editing](/en/guide/editing-and-export) (content = Markdown / design = spatial intent → coordinates)
- [Diagrams](/en/guide/diagrams): **12** native types (` ```diagram `) plus class/state/ER/mindmap via Mermaid, GFM tables, code, and images (self-contained data URIs)
- Standalone HTML output / PPTX native-vector export
- [Built-in offline AI](/en/guide/ai-setup) (bundled llamafile, environment-adaptive model tiers) plus an adoption gate for AI edits
- [Template](/en/guide/templates) creation, import, and repair (live preview in the creation modal, layout subsets, custom layouts)
- Collaboration host ([MCP](/en/guide/mcp)): upstream AI edits via Tools and the GUI reflects changes live

### Notes

::: warning macOS
Ad-hoc signed (not notarized). **Launch confirmed on Apple Silicon.** On newer macOS (15 Sequoia and later), a first-run "not notarized" warning appears, so open it via **System Settings → Privacy & Security → "Open Anyway"** (right-click → "Open" alone may not get through). No Intel Mac build is provided. Bug reports are welcome via [Issues](/en/guide/reporting-issues).
:::

Updates are **manual** for now (a Homebrew cask is planned for macOS in the future). See the
[release procedure](https://github.com/zyuuryuu/slidecraft/blob/main/RELEASING.md).
