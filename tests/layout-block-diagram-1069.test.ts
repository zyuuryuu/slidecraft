/**
 * layout-block-diagram-1069.test.ts — #1069: `<diagram>` inside a ```layout block. The block's solver says where the
 * figure goes; it is drawn, exported and checked like a ```diagram of its own.
 */
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { parseLayoutBlock } from "../src/engine/layout-block-parse";
import { layoutBlockFigures } from "../src/engine/layout-block-figures";
import { planLayoutBlock } from "../src/engine/layout-block-paint";
import { layoutTextFields } from "../src/engine/layout-block-text";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { buildCatalog } from "../src/engine/template-catalog";
import { deckHasCharts } from "../src/engine/pptx-native-chart";
import { generatePptx } from "../src/engine/placeholder-filler";
import { loadTemplate } from "../src/engine/template-loader";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";

const card = (label: string, value: string) => `<div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, white); border-radius:10px; padding:12px"><p>${label}</p><h2>${value}</h2></div>`;
const BARS = `type: xychart
title: ""
nodes: []
xychart:
  labels: true
  categories: [Q1, Q2, Q3, Q4]
  series:
    - {kind: bar, name: 売上, values: [31, 34, 37, 42]}`;
const RING = `type: pie
title: ""
pie: {style: doughnut, center: 144億}
nodes:
  - {id: a, label: クラウド, value: 80}
  - {id: b, label: 保守, value: 32}`;
const indent = (s: string) => s.replace(/^/gm, "      ");
const BLOCK = `<div style="display:flex; gap:16px">
  ${card("売上", "144 億")}
  ${card("営業利益", "65 億")}
  ${card("解約率", "1.2%")}
</div>
<div style="display:flex; gap:16px">
  <diagram style="flex:2">
${indent(BARS)}
  </diagram>
  <diagram>
${indent(RING)}
  </diagram>
</div>`;
const MD = `# 今期は計画を上回った\n\n\`\`\`layout\n${BLOCK}\n\`\`\`\n`;
const BOX = { x: 0.8, y: 1.6, w: 11.7, h: 5 };
const OPTS = { basePt: 18 };
const TEMPLATE = "public/templates/slide/エグゼクティブ_Executive_TemplateOnly.pptx";
const template = () => loadTemplate(new Uint8Array(readFileSync(TEMPLATE)));
const inside = (a: typeof BOX, b: typeof BOX) => a.x >= b.x - 1e-6 && a.y >= b.y - 1e-6 && a.x + a.w <= b.x + b.w + 1e-6 && a.y + a.h <= b.y + b.h + 1e-6;

describe("parse", () => {
  it("keeps the YAML as written, less the indent it stands in", () => {
    const { root, issues } = parseLayoutBlock(BLOCK);
    expect(issues).toEqual([]);
    const row = root.children[1];
    expect(row.t === "box" && row.children.map((c) => c.t === "diagram" && c.yaml)).toEqual([BARS, RING]);
  });
  it("reads < and & in the YAML as characters, not as tags", () => {
    const { root, issues } = parseLayoutBlock(`<diagram>\ntitle: "a < b & c"\n</diagram><p>後</p>`);
    expect(issues).toEqual([]);
    expect(root.children.map((c) => (c.t === "diagram" ? c.yaml : c.t))).toEqual(['title: "a < b & c"', "text"]);
  });
  it("reports a missing end tag, other attributes and other styles", () => {
    expect(parseLayoutBlock("<diagram>\ntype: pie").issues.map((i) => i.code)).toEqual(["parse"]);
    expect(parseLayoutBlock(`<diagram type="pie" style="padding:4px">\ntype: pie\n</diagram>`).issues.map((i) => i.code)).toEqual(["attr", "css"]);
  });
  it("leaves the block's text fields editable in the slide form", () => {
    expect(layoutTextFields(BLOCK)?.map((f) => f.text)).toEqual(["売上", "144 億", "営業利益", "65 億", "解約率", "1.2%"]);
  });
});

describe("solver: a figure with no size takes the room that is left", () => {
  it("puts the cards on top and the two charts below, inside the box, without overlap", () => {
    const { figures, issues } = layoutBlockFigures(BLOCK, BOX, OPTS);
    expect(issues).toEqual([]);
    expect(planLayoutBlock(BLOCK, BOX, OPTS).issues).toEqual([]);
    const [bars, ring] = figures.map((f) => f.region);
    expect(inside(bars, BOX) && inside(ring, BOX)).toBe(true);
    expect(bars.y + bars.h).toBeCloseTo(BOX.y + BOX.h, 5);
    expect(bars.x + bars.w).toBeLessThan(ring.x);
    expect(bars.w).toBeCloseTo(ring.w * 2, 5);
    const cards = planLayoutBlock(BLOCK, BOX, OPTS).laid.kids[0];
    expect(cards.y + cards.h).toBeLessThanOrEqual(bars.y + 1e-6);
  });
  it("does the same in a grid, and in a card with a heading", () => {
    const src = `<div style="display:grid; grid-template-columns:1fr 1fr; gap:16px"><div style="background:var(--bg2); padding:16px"><h3>四半期</h3><diagram>\n${BARS}\n</diagram></div><diagram>\n${RING}\n</diagram></div>`;
    const { figures } = layoutBlockFigures(src, BOX, OPTS);
    expect(planLayoutBlock(src, BOX, OPTS).issues).toEqual([]);
    expect(figures).toHaveLength(2);
    expect(figures[1].region.h).toBeCloseTo(BOX.h, 5);
    expect(figures[0].region.y + figures[0].region.h).toBeCloseTo(BOX.y + BOX.h - 16 / 96, 5);
    expect(figures[0].backdrop).toMatch(/^#[0-9A-F]{6}$/); // the card's fill, for the ink on it
    expect(figures[1].backdrop).toBeUndefined();
  });
  it("follows a written width and height", () => {
    const { figures } = layoutBlockFigures(`<diagram style="width:480px; height:192px">\n${RING}\n</diagram>`, BOX, OPTS);
    expect(figures[0].region).toMatchObject({ x: BOX.x, y: BOX.y, w: 5, h: 2 });
  });
  it("reports a block with no room left for the figure", () => {
    const src = `<div style="height:440px"><p>高い</p></div><diagram>\n${BARS}\n</diagram>`;
    expect(planLayoutBlock(src, BOX, OPTS).issues.map((i) => i.code)).toContain("overflow");
  });
});

describe("one placement for the exports and the checks", () => {
  it("exports the figures as shapes, or as two charts PowerPoint can edit, at the solver's place", async () => {
    const tpl = await template();
    const deck = parseMd(MD);
    const kinds: string[] = [];
    const zip = await JSZip.loadAsync(await generatePptx(deck, tpl, undefined, { charts: "native", onFigure: (k) => kinds.push(k) }));
    expect(kinds).toEqual(["native", "native"]);
    expect(Object.keys(zip.files).filter((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f))).toHaveLength(2);
    const slide = await zip.file("ppt/slides/slide1.xml")!.async("string");
    expect(slide).toContain("144 億"); // the cards are still there
    const lone = await JSZip.loadAsync(await generatePptx(deck, tpl));
    const shapes = await lone.file("ppt/slides/slide1.xml")!.async("string");
    for (const label of ["Q1", "42", "クラウド"]) expect(shapes).toContain(label);
    const ids = [...shapes.matchAll(/<p:cNvPr\b[^>]*?\bid="(\d+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(deckHasCharts(deck)).toBe(true);
  });
  it("reports what is wrong inside a figure like a ```diagram of its own", async () => {
    const tpl = await template();
    const review = (block: string) => {
      const deck = parseMd(`# 題\n\n\`\`\`layout\n${block}\n\`\`\`\n`);
      return diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts, tpl.themeColors, tpl.themeFonts).map((x) => x.id);
    };
    expect(review(BLOCK).filter((id) => /layout-block|chart|diagram/.test(id))).toEqual([]);
    expect(review("<diagram>\ntype: nope\n</diagram>")).toContain("diagram-invalid");
    expect(review(`<diagram>\n${BARS.replace("  labels: true", "  ymax: 40")}\n</diagram>`)).toContain("chart-value-outside-axis");
    expect(review(`<div style="display:flex"><diagram style="width:130px">\n${BARS}\n</diagram></div>`)).toContain("layout-block-fit");
  });
  it("leaves out a figure whose YAML cannot be read, and exports the rest", async () => {
    const deck = parseMd("# 題\n\n```layout\n<p>本文</p>\n<diagram>\ntype: nope\n</diagram>\n```\n");
    const zip = await JSZip.loadAsync(await generatePptx(deck, await template()));
    expect(await zip.file("ppt/slides/slide1.xml")!.async("string")).toContain("本文");
  });
  it("round-trips through Markdown unchanged", () => {
    const deck = parseMd(MD);
    const out = serializeMd(deck);
    expect(out).toContain(BLOCK);
    expect(parseMd(out).slides).toEqual(deck.slides);
  });
});
