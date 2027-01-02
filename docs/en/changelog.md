# Changelog

Notable changes to Alledito (formerly SlideCraft). The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versioning follows [Semantic Versioning](https://semver.org/) (**the 0.x line is an early release — breaking changes are possible even in MINOR versions**).

- Full change history: [CHANGELOG.md](https://github.com/zyuuryuu/slidecraft/blob/main/CHANGELOG.md)
- Comprehensive log of shipped features: [shipped.md](https://github.com/zyuuryuu/slidecraft/blob/main/docs/shipped.md)

## [Unreleased]

## [0.7.0] — 2027-01-02

A minor release with major gains in **the range of charts and diagrams, pages that hold many elements, the look of the built-in templates, support for company templates, and working with several AI sessions at once**. The sample slides were reviewed in the real PowerPoint 2021.

> **What changes from the previous version**
>
> - **The app is now called Alledito (formerly SlideCraft).** Your settings, templates and AI app entries carry over. On Windows and Linux, run the same kind of installer to replace SlideCraft; with Homebrew, run the migration commands once (see [Upgrading from SlideCraft](guide/installation.md#from-slidecraft)).
> - **Slides are no longer split automatically.** When the body does not fit, the review tells you (see [When the body overflows](guide/markdown-authoring.md#when-the-body-overflows)).
> - **The AI sees only the documents you hand over**, one by one, from ✨ AI (see the [MCP guide](guide/mcp.md)).
> - **Files the AI exports go to the `Alledito` folder in your Documents.**
> - **Hints about Japanese wording (commas, full stops, long bullets) are gone.**
> - **The same manuscript can look different.** Margins and fonts of the built-in templates, chart colors and text sizes, the arrangement of flowcharts, the placement of text and figures, table alignment (`:-:` and `--:` now take effect) and page numbers have changed. The `.scft` format is the same as in v0.6.0.
> - **Export again any PPTX made with a built-in template in an earlier version.** PowerPoint ignored the title colors and text sizes in those files.
> - After updating, quit and reopen your AI app as well. If your own program uses the MCP server, the shape of its replies has changed too: see the compatibility notes in the [CHANGELOG](https://github.com/zyuuryuu/slidecraft/blob/main/CHANGELOG.md) (Japanese).

### Added

- **More charts and chart annotations** — stacked, 100%, horizontal and waterfall bars, area, doughnut, scatter and bubble charts. Add a second axis, target lines, growth arrows, or a column of numbers in line with the bars (see [Diagrams](guide/diagrams.md)).
- **Export charts as PowerPoint charts** — choose "Editable charts" in 📁 File, and the recipient can change the numbers in PowerPoint.
- **Plan charts and 2×2 charts with sized circles** — roadmaps with task names inside the bars, and priority maps where the circle shows the cost.
- **Tables that show their numbers** — shading, bars inside cells, share bars and ○◔◑◕● ratings. Align columns, and highlight a recommended column, row or cell.
- **Text inside custom figures** — cycles, funnels, overlapping circles and more, as shapes you can edit in PowerPoint.
- **Pages with many elements** — a page with 5 to 8 elements (conclusion, figure, table, numbers, source) is arranged on one slide in the way that reads best. Number cards and charts can share a slide.
- **Stickers and a chapter tracker** in the top right corner. One option or card in a set can also be made to stand out.
- **Column widths, and the direction and colors of flowcharts** — set the widths of 2 or 3 columns with `<!-- col width=40% -->` or in the form. Flowcharts keep the direction you wrote, and colors written in Mermaid appear in the figure.
- **Several AI sessions at once** — each conversation can build its own document. None overwrites another's changes unknowingly, and you can see which AI made each change.
- **16 page patterns for management reports** that AI apps pick by the question a page answers.
- **Form** — edit chart numbers in a grid. You can also change the icons, colors and order of cards.
- **Write the body freely in one field** — lines starting with "・", "1." or "①", and indents made with full-width spaces or tabs, become bullets, numbers and levels. Bullets pasted from Word are read the same way, and cells pasted from Excel become a table.
- **Document tabs** — open documents are listed below the top bar, and **＋** starts a new one (see [Deck Tabs](guide/editing-and-export.md#deck-tabs)).
- **Your work is kept safe** — closing with unsaved changes asks first, and after a crash the next start offers your documents back. Ctrl+S (⌘S on a Mac) saves over the same file.
- **Drop files on the window** to open them (desktop app).
- **Change a template's colors** in "Adjust template".
- **Alternative text** for figures, charts and tables is written into the PPTX automatically.

### Changed

- **All six built-in templates were refined** — one left edge, larger numbers, and soft panels behind comparisons and cards. Slides with little content get wider spacing and larger text inside their boxes.
- **Text and figures** go side by side or one below the other, whichever reads better.
- **Larger text in charts and diagrams.** Flowcharts that would be too small to read are rearranged, and sequence diagrams pick a text size that suits the space they get.
- **Chart colors** come from the template's theme. Increases are green and decreases red.
- **Better line breaks** — Japanese titles, body text, tables and cards no longer break in the middle of a word.
- **The review warns only about visible problems**, so false overflow warnings are now rare.
- **🎨 Template moved from the top bar into 📁 File.** Text in the app is darker, buttons are larger, and the wording is short and factual. Connecting an AI app now says "Add to settings" instead of "Register".
- **The AI uses fewer tokens**, its visual checks are faster, and the same warning is not sent twice.

### Fixed

- Text sizes, colors and bold of the built-in templates now take effect in PowerPoint.
- Page numbers now appear in every export.
- Company templates: the design is no longer replaced by a built-in one; titles, subtitles, figures and cards no longer disappear; second slide masters are read; and `.potx` files can be imported.
- A damaged template file is refused with a reason when you import it.
- Slanted lines, shadows, pictures and bullet levels of a template look the same in the preview and PDF as in the PPTX, also in 4:3 and A4.
- Charts draw negative values, numbers such as `1,200` and unquoted years correctly.
- Boxes and lines of Mermaid flowcharts, titles and notes of figures, and the first card of a set no longer vanish without a word.
- The second area of a divided page and the chapter name (`Kicker:`) no longer vanish, and text written after a table appears below it.
- Flowchart lines no longer cross boxes, their labels sit next to their own line, and chart numbers no longer overlap.
- Templates imported after the AI started are now listed for the AI.
- F5 and Ctrl+R no longer wipe open documents, and a failed save is reported.
- While a document is shared, text you typed is kept even if the AI changes the document at the moment of sending.
- Editing a title such as "2. Issues" in the form no longer changes its number, and line breaks in the center of a doughnut chart are kept.
- On Windows, the `.exe` installer completes while an AI app is open, and it carries the Alledito icon.
- Opening the same AI app twice no longer drops the first connection, and the Claude Code inside the desktop app is found.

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
