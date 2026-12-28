/**
 * slide-pattern-tree.test.ts — the driver-tree pattern writes no coordinate, so its lines must meet the boxes at any
 * body size, in any frame, and with two or three parts to a box.
 */
import { describe, it, expect } from "vitest";
import { driverTree, type TreeNode } from "../src/engine/slide-pattern-tree";
import { planLayoutBlock } from "../src/engine/layout-block-paint";
import type { Laid } from "../src/engine/layout-block-flex";

const leaf = (label: string): TreeNode => ({ label, change: "+1", before: 10, now: 11, note: "横ばい" });
const tree = (parts: number): TreeNode => ({
  label: "売上", change: "+24", before: 120, now: 144,
  parts: [1, 2].map((k) => ({ label: `事業${k}`, change: "+2", before: 60, now: 72, parts: Array.from({ length: parts }, (_, i) => leaf(`要因${k}-${i}`)) })),
});
const all = (l: Laid): Laid[] => [l, ...l.kids.flatMap(all)];
const middle = (l: Laid) => l.y + l.h / 2;

describe.each([[2, 18, 4.3, 9], [2, 12, 4.8, 11.7], [3, 12, 4.8, 11.7]])("%i parts, %ipt body, %fin high, %fin wide", (parts, basePt, h, w) => {
  const { laid, issues } = planLayoutBlock(driverTree(tree(parts), "来期の打ち手"), { x: 0.8, y: 1.9, w, h }, { basePt });
  const boxes = all(laid);
  // A box = a rounded fill that holds a label; a line end = a 2px high strip.
  const cards = boxes.filter((l) => l.node.t === "box" && l.node.style.radius && l.kids.length === 2);
  const strips = boxes.filter((l) => l.node.t === "box" && l.node.style.bg && Math.abs(l.h - 2 / 96) < 1e-6);
  it("fits without a warning", () => expect(issues).toEqual([]));
  it("draws every node, with one line end at each side that is joined", () => {
    expect(cards).toHaveLength(3 + 2 * parts);
    expect(strips).toHaveLength(3 + 2 + 2 * parts); // out of 3 boxes, into all but the first
  });
  it("every line end is level with the middle of a box it touches", () => {
    for (const s of strips) {
      const near = cards.filter((c) => Math.abs(c.x + c.w - s.x) < 0.01 || Math.abs(c.x - (s.x + s.w)) < 0.01);
      expect(Math.min(...near.map((c) => Math.abs(middle(c) - middle(s))))).toBeLessThan(0.02);
    }
  });
});
