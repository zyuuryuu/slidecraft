/**
 * layout-block-guide.ts — #854 (ADR-0044 D1): what the upstream AI is told about the ```layout block.
 * One text, read by the slide system prompt (llm-prompts) and so by the MCP authoring guide. The
 * vocabulary listed here is the parser's (layout-block-parse) and the icon list is the generated data
 * (lucide-icons) — so the guide cannot advertise something the renderer ignores (R8). Pure (R2).
 */
import { LUCIDE_ICONS } from "./lucide-icons";

export function layoutBlockPrompt(): string {
  return `## Layout Blocks (cards, icon rows, numbered steps)

For a designed arrangement inside the body box — icon cards, a grid, numbered steps with icons — write a
\`\`\`layout fence with a SAFE SUBSET of HTML/CSS. It is laid out deterministically inside the template's
body box and exported as native, editable PowerPoint shapes (rounded rectangles, text boxes, vector icons).

- Tags: \`div\`, \`h1\`–\`h3\` (heading font), \`p\` (body font), \`<icon name="…"/>\`,
  \`<img src="data:image/png;base64,…" alt="…"/>\` (PNG/JPEG/GIF/WebP/BMP data URI only; \`object-fit: cover | contain\`,
  \`border-radius\` or \`50%\` for a circle), \`<svg viewBox="0 0 W H">\` with rect / circle / ellipse / line / polyline /
  polygon / path / text (\`fill\` / \`stroke\` = theme tokens or none, \`stroke-width\` in viewBox units). See "Drawings" below.
- Inside \`h1\`–\`h3\` / \`p\`: \`<strong>\` / \`<b>\` (bold), \`<em>\` / \`<i>\` (italic) and
  \`<span style="color:var(--accent2); font-weight:bold">\` for a stretch of one line.
- \`<diagram>\`YAML\`</diagram>\`: a chart or diagram INSIDE the block, with the same YAML as a \`\`\`diagram fence
  (start it on a new line). Use it to put number cards and charts on ONE slide: cards in a flex row, then a flex row of
  diagrams below. A diagram takes the room that is left; only \`width\`, \`height\` and \`flex\` may be set on it.
  Charts written as separate \`\`\`diagram fences each take a column of their own and squeeze the cards.
  Numbers or words that belong to each bar go in the chart's \`table\`, never in a column beside it.
- CSS (in \`style\` only): display (flex | grid | block), flex-direction, flex, grid-template-columns
  (\`repeat(3, 1fr)\`, \`1fr 2fr\` or \`170px 1fr 90px\`), gap, padding, align-items, justify-content, width, height, background,
  border (\`2px solid …\`), border-radius, color, font-size (small | medium | large | x-large | xx-large | xxx-large | 4em | 5em | 6em),
  font-weight, text-align, object-fit. Lengths are px on a 1280×720 slide; \`width\` / \`height\` also take \`100%\`.
- Sizes are multiples of the template's body text: xx-large = 2×, xxx-large = 3×, 4em / 5em / 6em = 4× / 5× / 6×. Above xx-large
  is for ONE short hero number (\`<h1 style="font-size:4em; color:var(--accent1)">89%</h1>\`), not for a sentence:
  it stays on one line and gets smaller (down to xx-large) when the column is too narrow.
- A block with more in it than fits is drawn with smaller text and gaps together (never under 11pt) before
  layout-block-fit reports it. A chart keeps a readable height first.
- A block is as tall as its content unless told to fill: \`flex:1\` or \`height:100%\` on a top-level \`div\` takes the height
  left in the body box, and grid rows share it equally. \`justify-content:center\` centres what is inside a tall card.
- Colours: THEME TOKENS ONLY — \`var(--accent1)\`…\`var(--accent6)\`, \`var(--tx1)\`, \`var(--tx2)\`,
  \`var(--bg1)\`, \`var(--bg2)\`; a quiet tint via \`color-mix(in srgb, var(--accent1) 12%, var(--bg1))\` (pale on a
  light template, dark on a dark one), always lighter / darker via \`… 40%, white)\` / \`… 70%, black)\`
  (exported as PowerPoint theme colours, so they follow a theme change). No #hex / rgb(), no other mix of two tokens.
  Text with no \`color\` is the template's text colour, or \`var(--bg1)\` on a fill where that would be unreadable —
  so leave \`color\` out unless you need an accent; it then reads on light and dark templates alike.
- Anything else is ignored and reported by get_deck_issues (layout-block-unsupported); overflow, text under
  10pt, low contrast and a number or word cut across lines are reported as layout-block-fit — fix the block when you see them (layout-block-tight = readable, only a hint).

\`\`\`\`
\`\`\`layout
<div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:24px">
  <div style="background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:12px; padding:24px; display:flex; flex-direction:column; gap:12px">
    <icon name="rocket" style="color:var(--accent1); width:56px"/>
    <h3>速く作る</h3>
    <p>原稿から数分でスライドに</p>
  </div>
  …two more cards…
</div>
\`\`\`
\`\`\`\`

Number cards above two charts:

\`\`\`\`
\`\`\`layout
<div style="display:flex; gap:16px">
  <div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px; padding:12px 20px"><p>売上</p><h2>144 億</h2></div>
  …more cards…
</div>
<div style="display:flex; gap:16px">
  <diagram style="flex:2">
    type: xychart
    nodes: []
    xychart:
      categories: [Q1, Q2]
      series:
        - {kind: bar, name: 売上, values: [31, 34]}
  </diagram>
  <diagram>…</diagram>
</div>
\`\`\`
\`\`\`\`

### Drawings (\`<svg>\`): cycle, hub and spokes, funnel, overlapping circles, pyramid, chevrons, callouts, flow bands

When no \`\`\`diagram type fits, draw the figure with standard SVG. Every shape and text stays editable in PowerPoint.

- \`<text x y>\`: \`text-anchor\` (start | middle | end), \`dominant-baseline="middle"\` to centre on y, \`font-weight\`, \`font-size\` in
  viewBox units (or small … xx-large = the template's sizes). It never wraps: start each further line with
  \`<tspan x="…" dy="1.3em">\`; a \`<tspan fill font-weight>\` without x / dy styles a stretch of the line.
  Leave \`fill\` out of text: it is then dark or white, whichever reads on the shape under it.
- See-through fills: \`fill-opacity="0.35"\`. Dashed lines: \`stroke-dasharray="6 4"\`. Arrows: \`marker-end="arrow"\` (also
  \`marker-start\`, and \`dot\`) on line / polyline / open path; no \`<defs>\` needed.
  Neutral lines: \`var(--tx1)\` (\`--tx2\` can vanish into the page on some templates). A thick arc with an arrow makes a cycle.
- A full-width drawing fits a viewBox of about 1000×420; there, font-size 20 is about 16pt and 13 is the 10pt minimum. Beside
  other content, use a viewBox of that box's shape. Write shapes first, texts last. No \`<g>\`, \`transform\`, gradients or \`style\`.
- get_deck_issues reports text that is too small, sticks out of its shape or the drawing, overlaps, or is hidden.

\`\`\`\`
\`\`\`layout
<svg viewBox="0 0 1000 420">
  <line x1="320" y1="90" x2="430" y2="160" stroke="var(--accent1)" stroke-width="3" marker-end="arrow"/>
  <rect x="60" y="30" width="260" height="110" rx="10" fill="color-mix(in srgb, var(--accent1) 12%, white)"/>
  <circle cx="500" cy="210" r="90" fill="var(--accent1)"/>
  <text x="500" y="210" text-anchor="middle" dominant-baseline="middle" font-size="30" font-weight="bold">会員証</text>
  <text x="190" y="78" text-anchor="middle" font-size="24" font-weight="bold">買い物<tspan x="190" dy="32" font-size="19" font-weight="normal">ポイントで払う</tspan></text>
  …
</svg>
\`\`\`
\`\`\`\`

Icons (lucide): ${Object.keys(LUCIDE_ICONS).join(", ")}`;
}
