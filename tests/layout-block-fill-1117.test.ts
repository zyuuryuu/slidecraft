/**
 * layout-block-fill-1117.test.ts — #1117: a hero number larger than twice the body text, and boxes that take the
 * height left in the block (grid rows share it, `height:100%` / `width:100%` ask for it).
 */
import { describe, it, expect } from "vitest";
import { paintLayoutBlock, planLayoutBlock } from "../src/engine/layout-block-paint";
import { layoutBlockPrompt } from "../src/engine/layout-block-guide";
import { paintToShapeXml } from "../src/engine/pptx-writer";
import type { Laid } from "../src/engine/layout-block-flex";

const BOX = { x: 0.8, y: 1.8, w: 11.7, h: 4.8 };
const plan = (src: string) => planLayoutBlock(src, BOX, { basePt: 14 });
const bottom = (l: Laid) => l.y + l.h;
const BLOCK_BOTTOM = BOX.y + BOX.h;

describe("font-size steps for one big number", () => {
  it.each([["xx-large", 28], ["xxx-large", 42], ["4em", 56], ["5em", 70], ["6em", 84]])("%s", (step, pt) => {
    const { laid, issues } = plan(`<h1 style="font-size:${step}">89%</h1>`);
    expect(issues).toEqual([]);
    expect(laid.kids[0].pt).toBe(pt);
    expect(layoutBlockPrompt()).toContain(step);
  });
  it("stays on one line in a narrow column, never smaller than xx-large", () => {
    const at = (px: number, text = "1,234人") => plan(`<div style="width:${px}px"><h1 style="font-size:6em">${text}</h1></div>`).laid.kids[0].kids[0];
    const fit = at(250);
    expect(fit.lines).toEqual(["1,234人"]);
    expect(fit.pt).toBeGreaterThan(28);
    expect(fit.pt).toBeLessThan(84);
    expect(at(60).pt).toBe(28); // the floor: what still does not fit is reported (word-break)
  });
  it("other sizes stay outside the subset and are reported", () => {
    for (const v of ["9em", "40px", "0.5em"]) expect(plan(`<h1 style="font-size:${v}">1</h1>`).issues.map((i) => i.code)).toEqual(["css"]);
  });
});

describe("grid rows share the height left", () => {
  const cell = (t: string, s = "") => `<div style="background:var(--accent1); ${s}"><h3>${t}</h3></div>`;
  const grid = (style: string, cells: string) => `<div style="display:grid; grid-template-columns:repeat(2, 1fr); gap:16px; ${style}">${cells}</div>`;
  it("a 2×2 grid with flex:1 reaches the bottom of the block in equal rows", () => {
    const { laid, issues } = plan(grid("flex:1", ["a", "b", "c", "d"].map((t) => cell(t)).join("")));
    const k = laid.kids[0].kids;
    expect(issues).toEqual([]);
    expect(bottom(k[3])).toBeCloseTo(BLOCK_BOTTOM, 6);
    for (const c of k) expect(c.h).toBeCloseTo(k[0].h, 6);
    expect(k[2].y - bottom(k[0])).toBeCloseTo(16 / 96, 6);
  });
  it("what is inside a stretched card can be centred in it", () => {
    const { laid } = plan(grid("flex:1", cell("a", "justify-content:center") + cell("b")));
    const [a, b] = laid.kids[0].kids;
    expect(a.kids[0].y + a.kids[0].h / 2).toBeCloseTo(BOX.y + BOX.h / 2, 6);
    expect(b.kids[0].y).toBeCloseTo(BOX.y, 6);
  });
  it("a grid without a height of its own keeps its rows as high as their content", () => {
    const { laid } = plan(grid("", ["a", "b", "c", "d"].map((t) => cell(t)).join("")));
    expect(bottom(laid.kids[0].kids[3])).toBeLessThan(BOX.y + 1.5);
  });
  it("rows with a figure still take all of it (#1069)", () => {
    const { laid } = plan(grid("flex:1", `${cell("a")}${cell("b")}<diagram>\ntype: pie\n</diagram><diagram>\ntype: pie\n</diagram>`));
    const k = laid.kids[0].kids;
    expect(k[0].h).toBeCloseTo((14 * 1.25 * 1.25) / 72, 6);
    expect(bottom(k[2])).toBeCloseTo(BLOCK_BOTTOM, 6);
  });
});

describe("width:100% / height:100% take what is left", () => {
  it("a full-height row of cards reaches the bottom of the block, under a title", () => {
    const { laid, issues } = plan(`<h3>題名</h3><div style="display:flex; gap:12px; height:100%"><div style="width:100%"><p>a</p></div><div style="width:100%"><p>b</p></div></div>`);
    expect(issues).toEqual([]);
    const row = laid.kids[1];
    expect(row.y).toBeCloseTo(bottom(laid.kids[0]), 6);
    expect(bottom(row)).toBeCloseTo(BLOCK_BOTTOM, 6);
    expect(row.kids[0].w).toBeCloseTo(row.kids[1].w, 6);
    expect(row.kids[1].x + row.kids[1].w).toBeCloseTo(BOX.x + BOX.w, 6);
  });
  it("one card is stretched where the others are centred", () => {
    const { laid } = plan(`<div style="display:flex; align-items:center; flex:1"><div style="height:100%; flex:1"><p>a</p></div><div style="flex:1"><p>b</p></div></div>`);
    const [a, b] = laid.kids[0].kids;
    expect(a.h).toBeCloseTo(BOX.h, 6);
    expect(b.h).toBeLessThan(1);
  });
  it("an image keeps its shape when only its width is full", () => {
    const { laid, issues } = plan(`<div style="width:300px"><svg viewBox="0 0 30 10" style="width:100%"><rect x="0" y="0" width="30" height="10" fill="var(--accent1)"/></svg></div>`);
    expect(issues).toEqual([]);
    expect(laid.kids[0].kids[0].h).toBeCloseTo(300 / 96 / 3, 6);
  });
  it("other percentages, and an icon's, are reported", () => {
    expect(plan(`<div style="width:40%"><p>a</p></div>`).issues.map((i) => i.code)).toEqual(["css"]);
    expect(plan(`<icon name="rocket" style="width:100%"/>`).issues.map((i) => i.code)).toEqual(["css"]);
  });
});

describe("export", () => {
  const xml = (src: string) => paintToShapeXml((dt) => { paintLayoutBlock(dt, src, BOX, { basePt: 14 }); });
  it("a hero number is written so that PowerPoint does not wrap it; other text still wraps", async () => {
    expect(await xml(`<h1 style="font-size:4em">89%</h1>`)).toContain('wrap="none"');
    expect(await xml(`<h1>89%</h1>`)).toContain('wrap="none"'); // a number with its unit is one word at any size
    expect(await xml(`<h1>前年比 89%</h1><p>前の年より高い</p>`)).not.toContain('wrap="none"');
  });
});
