/**
 * slide-pattern-tree.test.ts — the driver-tree pattern writes no coordinate, so its lines must meet the boxes at any
 * body size, in any frame, and with two steps or one.
 */
import { describe, it, expect } from "vitest";
import { driverTree, type TreeNode } from "../src/engine/slide-pattern-tree";
import { planLayoutBlock } from "../src/engine/layout-block-paint";
import { slidePatternById } from "../src/engine/slide-patterns";
import type { Laid } from "../src/engine/layout-block-flex";

const leaf = (label: string): TreeNode => ({ label, change: "+1", before: 10, now: 11, note: "横ばい" });
/** `n` leaves: 4 = two steps of two, 3 = one step of three (the two shapes the tips allow). */
const tree = (n: 3 | 4): TreeNode => ({
  label: "売上", change: "+24", before: 120, now: 144,
  parts: n === 3 ? [1, 2, 3].map((k) => leaf(`要因${k}`)) : [1, 2].map((k) => ({ label: `事業${k}`, change: "+2", before: 60, now: 72, parts: [1, 2].map((i) => leaf(`要因${k}-${i}`)) })),
});
const KEY = { before: "前年", now: "今年", unit: "億円" };
const all = (l: Laid): Laid[] => [l, ...l.kids.flatMap(all)];
const middle = (l: Laid) => l.y + l.h / 2;

describe.each([[4, 18, 4.3, 9], [4, 12, 4.8, 11.7], [4, 20, 4.5, 11], [3, 18, 4.3, 9]] as const)("%i leaves, %ipt body, %fin high, %fin wide", (n, basePt, h, w) => {
  const { laid, issues } = planLayoutBlock(driverTree(tree(n), KEY, "来期の打ち手"), { x: 0.8, y: 1.9, w, h }, { basePt });
  const boxes = all(laid);
  // A box = a rounded frame with its text and bars; a line end = a 2px high strip.
  const cards = boxes.filter((l) => l.node.t === "box" && l.node.style.radius && l.kids.length === 2);
  const strips = boxes.filter((l) => l.node.t === "box" && l.node.style.bg && Math.abs(l.h - 2 / 96) < 1e-6);
  it("fits without a warning", () => expect(issues).toEqual([]));
  it("draws the boxes of all three steps about equally wide", () => {
    const widths = cards.map((c) => c.w);
    expect(Math.max(...widths) / Math.min(...widths)).toBeLessThan(1.04);
  });
  it("draws every node, with one line end at each side that is joined", () => {
    expect(cards).toHaveLength(n === 3 ? 4 : 7);
    expect(strips).toHaveLength(n === 3 ? 1 + 3 : 3 + 6); // out of each box that is split, into all but the first
  });
  it("every line end is level with the middle of a box it touches", () => {
    for (const s of strips) {
      const near = cards.filter((c) => Math.abs(c.x + c.w - s.x) < 0.01 || Math.abs(c.x - (s.x + s.w)) < 0.01);
      expect(Math.min(...near.map((c) => Math.abs(middle(c) - middle(s))))).toBeLessThan(0.02);
    }
  });
});

describe("what a box says", () => {
  // The bars as they are DRAWN (inches), against the values: a height that is rounded on the way says something else
  // than the number beside it.
  const { laid } = planLayoutBlock(driverTree({ label: "売上", change: "+24", before: 120, now: 144, parts: [
    { label: "保守", change: "+1", before: 31, now: 32, note: "横ばい" }, { label: "機器", change: "-5", before: 37, now: 32, note: "縮小" },
  ] }, KEY, "結論"), { x: 0.8, y: 1.9, w: 11, h: 4.3 }, { basePt: 18 });
  const cards = all(laid).filter((l) => l.node.t === "box" && l.node.style.radius && l.kids.length === 2);
  const bars = cards.map((c) => c.kids[1].kids);
  it("draws every bar in proportion to its value, on one scale and one ground line", () => {
    const values = [[120, 144], [31, 32], [37, 32]];
    const perUnit = bars[0][1].h / 144;
    bars.forEach((pair, i) => pair.forEach((b, k) => expect(b.h / perUnit).toBeCloseTo(values[i][k], 1)));
    for (const [a, b] of bars) expect(a.y + a.h).toBeCloseTo(b.y + b.h, 6);
  });
  it("marks a fall by its shape and an arrow, not by colour alone", () => {
    const html = driverTree({ label: "全体", change: "-4", before: 10, now: 6, parts: [leaf("一部")] }, KEY, "結論");
    expect(html).toMatch(/border:2px solid [^;]*; background:var\(--bg1\)[^>]*><div style="flex:1"><p>全体<\/p><h3>-4 ↓/);
    expect(html.match(/↓/g)).toHaveLength(1);
  });
});

describe("the example's numbers", () => {
  it("the bars' values give the change written in each box, and parts add up to their total", () => {
    const { markdown } = slidePatternById("driver-tree")!;
    const boxes = [...markdown.matchAll(/<p>([^<]+)<\/p><h3>([+-])(\d+)[^<]*<\/h3><\/div><div style="height:48px[^>]*><div style="[^"]*height:([\d.]+)px[^>]*><\/div><div style="[^"]*height:([\d.]+)px/g)]
      .map((m) => ({ change: Number(m[3]) * (m[2] === "+" ? 1 : -1), drawn: ((Number(m[5]) - Number(m[4])) / 48) * 144 }));
    expect(boxes).toHaveLength(7);
    for (const b of boxes) expect(Math.abs(b.drawn - b.change)).toBeLessThan(0.05);
    const [all, cloud, a, b, rest, c, d] = boxes.map((x) => x.change);
    expect([cloud + rest, a + b, c + d]).toEqual([all, cloud, rest]);
  });
});
