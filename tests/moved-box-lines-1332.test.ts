/**
 * moved-box-lines-1332.test.ts — #1332: between boxes placed by hand no line runs through a name, and a frame is drawn
 * around what it holds, not around where the layout had put it.
 */
import { describe, expect, it } from "vitest";
import { DiagramSpecSchema, type DiagramSpec } from "../src/engine/schema";
import { computeLayout, type NodePosition } from "../src/engine/layout-engine";
import { planLines } from "../src/engine/diagram-lines";

type At = [x: number, y: number];
const W = 1.6, H = 0.7;
function figure(direction: string, boxes: Record<string, At | undefined>, edges: [string, string][], group = true): DiagramSpec {
  return DiagramSpecSchema.parse({
    type: "flowchart", direction, ...(group ? { groups: [{ id: "N", label: "図書館" }] } : {}),
    nodes: Object.entries(boxes).map(([id, at]) => ({ id, label: `窓口${id}`, ...(group ? { group: "N" } : {}), ...(at ? { override: { x: at[0], y: at[1], w: W, h: H } } : {}) })),
    edges: edges.map(([from, to]) => ({ from, to })),
  });
}
const drawn = (spec: DiagramSpec) => {
  const positions = computeLayout(spec);
  return { at: new Map(positions.map((p) => [p.nodeId, p])), lines: planLines(spec, positions, new Map()).lines };
};
const through = (points: { x: number; y: number }[], b: NodePosition): boolean => points.slice(1).some((q, i) => {
  const p = points[i], e = 1e-6;
  return Math.max(p.x, q.x) > b.x + e && Math.min(p.x, q.x) < b.x + b.w - e && Math.max(p.y, q.y) > b.y + e && Math.min(p.y, q.y) < b.y + b.h - e;
});
const clear = (spec: DiagramSpec): void => {
  const { at, lines } = drawn(spec);
  expect(lines).toHaveLength(spec.edges.length);
  for (const { edge, points } of lines) for (const n of spec.nodes) expect(through(points, at.get(n.id)!), `${edge.from}->${edge.to} ${n.id}`).toBe(false);
};
const ISSUE: [string, string][] = [["L", "V"], ["L", "E"], ["V", "E"]];

describe("boxes placed by hand (#1332)", () => {
  it.each([true, false])("one above the other in a figure that runs across (frame: %s): no line through a name", (group) => {
    const spec = figure("LR", { L: [2, 3], V: [5, 2], E: [5, 4.5] }, ISSUE, group);
    clear(spec);
    const { points } = drawn(spec).lines.find((l) => l.edge.from === "V")!;
    expect(points).toEqual([{ x: 5.8, y: 2 + H }, { x: 5.8, y: 4.5 }].map((p) => ({ x: expect.closeTo(p.x, 6), y: expect.closeTo(p.y, 6) })));
  });

  it.each(["LR", "RL", "TB", "BT"])("%s: whatever the place, also against the flow", (direction) => {
    for (const e of [[5, 4.5], [5.5, 0.6], [1, 2], [8, 2], [4, 5.5]] as At[]) for (const group of [true, false]) clear(figure(direction, { V: [5, 2], E: e }, [["V", "E"]], group));
  });

  it("there and back stay two lines", () => {
    const { lines } = drawn(figure("LR", { V: [5, 2], E: [5, 4.5] }, [["V", "E"], ["E", "V"]]));
    expect(Math.abs(lines[0].points[0].x - lines[1].points[0].x)).toBeGreaterThan(0.2);
  });

  it("the frame ends just past the boxes it holds", () => {
    const { at } = drawn(figure("LR", { L: [2, 3], V: [5, 2], E: [5, 4.5] }, ISSUE));
    const n = at.get("N")!;
    expect(n.x + n.w).toBeCloseTo(5 + W + 0.22 * n.scale, 6);
    expect(n.y + n.h).toBeCloseTo(4.5 + H + 0.22 * n.scale, 6);
    expect(n.x).toBeCloseTo(2 - 0.22 * n.scale, 6);
    expect(n.y).toBeLessThan(2 - 0.3 * n.scale); // the name has its strip
  });

  it("without a moved box nothing changes", () => {
    const spec = figure("LR", { L: undefined, V: undefined, E: undefined }, ISSUE);
    const positions = computeLayout(spec);
    const moved = { ...spec, nodes: spec.nodes.map((n) => { const p = positions.find((q) => q.nodeId === n.id)!; return { ...n, override: { x: p.x, y: p.y } }; }) };
    expect(computeLayout(moved).filter((p) => p.nodeId !== "N")).toEqual(positions.filter((p) => p.nodeId !== "N"));
  });
});
