/**
 * llm-prompts.ts — Generate prompts for LLM-assisted slide/diagram creation.
 *
 * Two prompt types:
 * 1. Slide deck generation: user topic → Markdown output
 * 2. Diagram generation: user description → DiagramSpec JSON output
 */

import { LAYOUT_NAMES } from "./slide-schema";
import { deckPlanSystemPrompt, slideMarkdownEditPrompt, slideCondensePrompt, slideRetrySystemPrompt } from "./deck-plan-prompts";
import { diagramSystemPrompt, diagramEditSystemPrompt, diagramRoutePrompt, type DiagramType } from "./diagram-type-prompts";
import { templateSpecSystemPrompt } from "./template-spec-prompts";
import type { LayoutCatalog, LayoutRole } from "./template-catalog";
import { fieldSlotOf, type FieldKind } from "./field-rows";
import { BUILTIN_LAYOUTS } from "./template-layout-library";
import { ICON_NAMES } from "./icon-catalog";
import { layoutBlockPrompt } from "./layout-block-guide";

// The diagram prompt surface moved to diagram-type-prompts.ts (two-stage per-type design); re-export so
// existing importers of these names keep resolving them from here.
export { diagramSystemPrompt, diagramEditSystemPrompt, diagramRoutePrompt, parseDiagramType, DIAGRAM_TYPES } from "./diagram-type-prompts";
export type { DiagramType, DiagramTypeInfo } from "./diagram-type-prompts";

/** The SYSTEM prompt actually sent for a given AI mode — the SAME selection ipc/ai.ts
 *  uses, exported so the task panel can show exactly what was sent. `today` is only used
 *  by the "slides" (whole-deck generation) prompt; "slide-retry" regenerates ONE of its slides that the
 *  floor had to strip (#107); `diagramType` picks the ONE diagram shape fragment for the
 *  diagram / diagram-edit modes (Stage 2 of the two-stage design). "condense" is the
 *  harness refine residue: a Markdown-ONLY sub-prompt (no design-ops branch) so a small model stays on format. */
export function systemPromptForMode(
  mode: "slides" | "slide-retry" | "slide" | "condense" | "diagram" | "diagram-edit" | "diagram-route" | "template-spec",
  today: string,
  diagramType?: DiagramType,
): string {
  return mode === "slides"
    ? deckPlanSystemPrompt(today)
    : mode === "slide-retry"
      ? slideRetrySystemPrompt()
      : mode === "slide"
        ? slideMarkdownEditPrompt()
      : mode === "condense"
        ? slideCondensePrompt()
        : mode === "template-spec"
          ? templateSpecSystemPrompt()
          : mode === "diagram-route"
              ? diagramRoutePrompt()
              : mode === "diagram-edit"
                ? diagramEditSystemPrompt(diagramType)
                : diagramSystemPrompt(diagramType);
}

// ── Slide deck prompt ──

/** #396/#402: the compare markers, advertised only when THIS template has a compare layout that holds 2
 *  regions — no catalog → the canonical set, which has Compare.2Option.Versus. The name is the one auto
 *  selection lands on for 2 regions (GROUP_MATCH: smallest groupCount ≥ 2, catalog order on ties —
 *  compare-guide.test locks the agreement, R8), so the guide tells the AI what it will actually get. */
function compareRules(catalog?: LayoutCatalog): string[] {
  const fits = (catalog ?? []).filter((e) => e.groupKind === "compare" && (e.groupCount ?? 0) >= 2);
  const name = catalog && catalog.length
    ? [...fits].sort((a, b) => a.groupCount! - b.groupCount!)[0]?.name
    : "Compare.2Option.Versus";
  if (!name) return [];
  return [
    `- Two-option comparison (A vs B): \`${name}\` — put one \`<!-- compare -->\` before EACH of the 2 regions (\`### option name\` + bullets)`,
    `- Before → After change (As-is → To-be): \`<!-- before -->\` before the first region, \`<!-- after -->\` before the second — same layout plus an arrow and Before/After labels (the first region is always Before)`,
  ];
}

/** The field rows the canonical built-in layouts have a slot for (the no-template default). */
const CANONICAL_FIELD_KINDS: ReadonlySet<FieldKind> = new Set(
  BUILTIN_LAYOUTS.flatMap((l) => l.placeholders.flatMap((p) => fieldSlotOf(p) ?? [])),
);

export function slideSystemPrompt(catalog?: LayoutCatalog): string {
  // Advertise the ACTUAL template's layouts when we have a catalog (alien-safe); else the canonical set
  // (manual copy with no template loaded). Same rule for the role-based selection guidance below.
  const names = catalog && catalog.length ? catalog.map((e) => e.name) : [...LAYOUT_NAMES];
  const layoutList = names.map((n, i) => `  ${i}. ${n}`).join("\n");

  const rule = (role: LayoutRole, canonical: string, desc: string, sep?: string): string | undefined => {
    const name = catalog ? catalog.find((e) => e.role === role)?.name : canonical;
    return name ? `- ${desc}: \`${name}\`${sep ? ` — put one \`${sep}\` before EACH region (content before the first is ignored)` : ""}` : undefined;
  };
  const layoutRules = [
    rule("title", "Title.1Title.Single", "First slide (opening)"),
    rule("section", "Section.1Title.Single", "Section dividers"),
    rule("content", "Content.1Body.Single", "Content with bullet points"),
    rule("columns", "Column.2Body.Equal", "Two/three-column comparison", "<!-- col -->"),
    rule("kpi", "KPI.*", "KPI / metrics", "<!-- kpi -->"),
    rule("process", "Process.*", "Process steps", "<!-- step -->"),
    ...compareRules(catalog),
    rule("closing", "Closing.1Message.Single", "Last slide (closing)"),
  ].filter(Boolean).join("\n");

  // #397/#398/#404 field rows — advertised only when THIS template has a slot for them (no catalog → the
  // canonical built-in set, read off its own layout defs by the same fieldSlotOf binding uses). A
  // template without the slot gets the prompt unchanged.
  const hasSlot = (k: FieldKind) =>
    catalog && catalog.length ? catalog.some((e) => e.fieldSlots?.some((s) => s.kind === k)) : CANONICAL_FIELD_KINDS.has(k);
  const fieldRows = [
    hasSlot("callout") ? "Takeaway: the slide's ONE message as one line (content slides — one per slide; shown in the callout band)" : undefined,
    hasSlot("source") ? "Source: where the data comes from (data/table slides — always cite; shown as the source line)" : undefined,
    hasSlot("kicker") ? "Kicker: a short category label shown above the title (content slides, e.g. \"SECTION 02 · Cost\"; title slides use Category:)" : undefined,
    "Sticker: a status tag of a few characters at the top right (試案 / 速報), only when the page has one",
    "Tracker: on — once, on the first `<!-- section -->` slide of a long deck: every page then lists the chapters at the top right with its own marked",
  ].filter(Boolean).map((l) => `\n${l}`).join("");

  return `You are a presentation assistant. Generate a slide deck in SlideCraft Markdown format based on the user's request.

## Output Format

Use this exact Markdown format:

\`\`\`
<!-- slide: LayoutName -->
# Slide Title
## Subtitle (for title slides)
> Subtitle (for content slides)

Body text with **bold** and *italic*.

- Bullet points
- Like this

Category: LABEL (title slides only)
Date: date info (title slides only)
Footer: footer text (title slides only)${fieldRows}
\`\`\`

## Slide Separators

Use \`---\` between slides.

## Available Layouts

${layoutList}

## Layout Selection Rules

${layoutRules}

## Group Cells (steps / cards / KPI)

Inside a region, a \`### heading\` may lead with a built-in icon \`:name:\` — drawn left of the heading
(an unknown name stays as text). Mark the CURRENT step with \`<!-- step * -->\` (its heading is emphasized), the recommended option with \`<!-- compare * -->\`:

\`\`\`
<!-- step -->
### :client: 要件
- 現状整理

<!-- step * -->
### :server: 設計
- 方式決定
\`\`\`

Icons: ${ICON_NAMES.join(", ")}

## Embedded Diagrams

For flowcharts or network diagrams, use fenced code blocks:

\`\`\`\`
\`\`\`diagram
type: flowchart
direction: TB
nodes:
  - id: a
    label: Node A
    shape: rounded_rect
  - id: b
    label: Node B
edges:
  - from: a
    to: b
    label: "connection"
groups:
  - id: group1
    label: "Group Name"
\`\`\`
\`\`\`\`

Or use Mermaid syntax (rendered as image):

\`\`\`\`
\`\`\`mermaid
graph TD
  A[Start] --> B{Decision}
  B -->|Yes| C[Action]
  B -->|No| D[End]
\`\`\`
\`\`\`\`

## Tables

For structured data — comparisons, key-value specs, schedules — use a GFM table (rendered as a NATIVE PowerPoint table, not an image):

\`\`\`
| 指標 | 値 |
| --- | --- |
| 売上 | ¥1.2M |
| 前年比 | +12% |
\`\`\`

Merged cells: \`<<\` joins a cell to the one on its left, \`^^\` to the one above (the joined area must be a rectangle). A header cell joined downwards makes a two-tier header:

\`\`\`
| 地域 | 2025年 | << |
| --- | --- | --- |
| ^^ | 上期 | 下期 |
| 東日本 | 120 | 135 |
\`\`\`

Column alignment: write \`:-:\` (center), \`:--\` (left) or \`--:\` (right) in the separator row; \`---\` right-aligns a column of numbers and left-aligns the rest.
In a comparison of options, center the option columns and highlight the recommended one with a line right below the table:

\`\`\`
| 観点 | A 案 | B 案（推奨） |
| --- | :-: | :-: |
| 初期費用 | △ 1.2 億 | ◎ 0.6 億 |
<!-- highlight: col=3 -->
\`\`\`

\`col=n\` / \`row=n\` tint and outline a whole column / row, \`cell=row,col\` (header = row 1), \`cell=2,1:2,3\` or \`cell="text"\` only tint cells.
An optional theme colour follows (\`accent1\` to \`accent6\`, default accent1). Highlight one thing per table, two at most.
To show values instead, add a word: \`cell=2,2:6,7 scale\` shades numbers (or 低 / 中 / 高) from low to high, \`col=3 bar\` draws a bar beside each number (cells like \`61 / 27 / 12\` become a bar split into shares; name them in the header the same way). Where high is bad (risk, cost) add \`good=low\`, where high is good \`good=high\`: bad turns red, good green.
In a cell, \`<br>\` starts a new line.
For ratings, write \`○\` \`◔\` \`◑\` \`◕\` \`●\` in the cells (optionally followed by a few words): they are drawn as filled circles. Say in the top left cell what a full one means (e.g. 塗りが多いほど良い).

${layoutBlockPrompt()}

## Code / Logs

For code or log output, use a fenced code block with a language (rendered monospace):

\`\`\`\`
\`\`\`python
def greet(name):
    return f"Hello, {name}"
\`\`\`
\`\`\`\`

## Red Circle / Box (emphasis)

To point at something, put \`<!-- mark: … -->\` lines right below the image line, table or diagram fence.
Shape is \`circle\` or \`rect\`. Point at the TARGET, never guess coordinates when a target exists:
a table cell \`cell=row,col\` (header = row 1), a range \`cell=2,1:2,3\`, a cell's text \`cell="4.2%"\`, or a
diagram node \`node=id\`. Only images take left/top/width/height in % of the image. An optional short
"label" is drawn in a chip with an arrow. Exported as movable PowerPoint shapes.
For a part of a SCREENSHOT, do not estimate the box: read a rough point off \`get_image_grid\` (10% grid)
and call \`snap_mark\` with it; it returns the mark line fitted to the button / field / row / link under
the point (pointing at a button's text means the button; \`prefer: "text"\` boxes the text only):

\`\`\`
| 項目 | 今期 |
| --- | --- |
| 解約率 | 4.2% |
<!-- mark: circle cell="4.2%" "未達" -->

![管理画面](data:image/png;base64,...)
<!-- mark: rect 62% 40% 14% 10% "ここを押す" -->
\`\`\`

## Speaker Notes

Put \`<!-- note -->\` on its own line; everything AFTER it (until the next \`---\`) is the slide's
speaker notes — plain Markdown (multiple lines, bullets, **bold** allowed), invisible on the slide:

\`\`\`
# Slide Title

- Key point only

<!-- note -->
Full explanation the presenter reads aloud.
- supporting detail
\`\`\`

One claim per slide, with all it needs to stand on its own: the chart or table, the reason, the so-what, the
source. Show how they relate by position, grouping and emphasis, not by more words. The notes hold what is said aloud.

## Sections & Table of Contents

Declare a chapter by writing a NORMAL section-cover slide and tagging it with \`<!-- section -->\`
(the chapter name stays a \`#\` heading). A slide block containing ONLY \`<!-- toc -->\` becomes a
DERIVED table-of-contents slide: its content (chapter numbers + names) is always re-derived from
the section-tagged slides, so the TOC can never drift from the actual chapters. Do not write TOC
content by hand.

\`\`\`
<!-- toc -->

---

<!-- section -->
# Chapter Name

> optional chapter subtitle
\`\`\`

## Rules

- Write in the same language as the user's request
- Use 6-10 slides for a typical presentation
- Include a title slide and closing slide
- Be concise — slides should not be walls of text
- Use bullet points, not paragraphs, for content slides
- Always specify the layout with \`<!-- slide: LayoutName -->\`

Output ONLY the SlideCraft Markdown — no preamble, no explanation, and do not wrap the whole document in a code fence.`;
}

export function generateSlidePrompt(userRequest: string, catalog?: LayoutCatalog): string {
  return `${slideSystemPrompt(catalog)}\n\n## User Request\n\n${userRequest}`;
}

// ── Diagram prompt (manual-copy) — the SHAPE prompts moved to diagram-type-prompts.ts ──

export function generateDiagramPrompt(userRequest: string, type?: DiagramType): string {
  return `${diagramSystemPrompt(type)}\n\n## User Request\n\n${userRequest}`;
}

// ── Combined prompt (user can choose) ──

export function generateCombinedPrompt(
  mode: "slides" | "diagram",
  userRequest: string,
  diagramType?: DiagramType,
  catalog?: LayoutCatalog,
): string {
  return mode === "slides"
    ? generateSlidePrompt(userRequest, catalog)
    : generateDiagramPrompt(userRequest, diagramType);
}
