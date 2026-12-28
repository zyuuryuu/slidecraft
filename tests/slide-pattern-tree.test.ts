/**
 * slide-pattern-tree.test.ts — the driver-tree pattern writes no coordinate, so its lines must meet the boxes at any
 * body size, in any frame, and with two steps or one.
 */
import { describe, it, expect } from "vitest";
import { driverTree, type TreeNode } from "../src/engine/slide-pattern-tree";
import { planLayoutBlock } from "../src/engine/layout-block-paint";
import type { Laid } from "../src/engine/layout-block-flex";

const leaf = (label: string): TreeNode => ({ label, change: "+1", before: 10, now: 11, note: "横ばい" });
/** `n` leaves: 4 = two steps of two, 3 = one step of three (the two shapes the tips allow). */
const tree = (n: 3 | 4): TreeNode => ({
  label: "売上", change: "+24", before: 120, now: 144,
  parts: n === 3 ? [1, 2, 3].map((k) => leaf(`要因${k}`)) : [1, 2].map((k) => ({ label: `事業${k}`, change: "+2", before: 60, now: 72, parts: [1, 2].map((i) => leaf(`要因${k}-${i}`)) })),
});
const all = (l: Laid): Laid[] => [l, ...l.kids.flatMap(all)];
const middle = (l: Laid) => l.y + l.h / 2;

describe.each([[4, 18, 4.3, 9], [4, 12, 4.8, 11.7], [4, 20, 4, 11], [3, 18, 4.3, 9]] as const)("%i leaves, %ipt body, %fin high, %fin wide", (n, basePt, h, w) => {
  const { laid, issues } = planLayoutBlock(driverTree(tree(n), "来期の打ち手"), { x: 0.8, y: 1.9, w, h }, { basePt });
  const boxes = all(laid);
  // A box = a drawing with its frame and bars (a note has only text); a line end = a 2px high strip.
  const cards = boxes.filter((l) => l.node.t === "svg" && l.node.shapes.length > 1);
  const strips = boxes.filter((l) => l.node.t === "box" && l.node.style.bg && Math.abs(l.h - 2 / 96) < 1e-6);
  it("fits without a warning", () => expect(issues).toEqual([]));
  it("draws the boxes of all three steps about equally wide, so their text is equally large", () => {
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
  const html = driverTree({ label: "売上", change: "+20", before: 80, now: 100, parts: [
    { label: "上がった", change: "+30", before: 20, now: 50, note: "新しい契約" }, { label: "下がった", change: "−10", before: 60, now: 50, note: "解約" },
  ] }, "結論");
  const boxOf = (label: string) => html.split("<svg").find((s) => s.includes(`>${label}<`))!;
  const bars = (label: string) => [...boxOf(label).matchAll(/width="10" height="(\d+)"/g)].map((m) => Number(m[1]));
  it("draws the bars of all boxes on one scale", () => {
    expect([bars("売上"), bars("上がった"), bars("下がった")]).toEqual([[35, 44], [9, 22], [26, 22]]);
  });
  it("marks a fall by shape, not by colour alone", () => {
    expect(boxOf("下がった")).toMatch(/stroke-dasharray.*−10 ↓/);
    for (const up of ["売上", "上がった"]) expect(boxOf(up)).not.toMatch(/stroke-dasharray|↓/);
  });
});
