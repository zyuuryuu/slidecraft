/**
 * boxes-outside-groups-1328.test.ts — #1328: a box outside a frame stands in line with the box in the frame it is joined
 * to, and a dashed line between the two ends of a branch leaves them side by side.
 */
import { describe, expect, it } from "vitest";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { computeLayout, type NodePosition } from "../src/engine/layout-engine";
import { nestedRoutes } from "../src/engine/nested-layout";
import { arrangedSpec } from "../src/engine/draw-target";
import { arrangedIn } from "../src/engine/figure-draw-region";
import { diagramNodeBoxes } from "../src/engine/diagram-painter";
import { paintedExtent } from "../src/engine/figure-painted-extent";

const figure = (direction: string, ...more: string[]) => mermaidToDiagramSpec([`flowchart ${direction}`, "A[外の人]", "subgraph N[社内]", "R[入口]", "L[中継]", "V[装置甲]", "E[装置乙]", "end",
  "A -->|①| R", "R -->|②| L", "L -->|③| V", "L -->|④| E", ...more].join("\n"))!;
const at = (spec: ReturnType<typeof figure>) => {
  const byId = new Map(computeLayout(spec).map((p) => [p.nodeId, p]));
  return (id: string): NodePosition => byId.get(id)!;
};
const midX = (p: { x: number; w: number }) => p.x + p.w / 2;
const midY = (p: { y: number; h: number }) => p.y + p.h / 2;
const route = (spec: ReturnType<typeof figure>, from: string, to: string) =>
  nestedRoutes(spec, computeLayout(spec)).get(spec.edges.find((e) => e.from === from && e.to === to)!)!;

describe("boxes outside a frame (#1328)", () => {
  it.each(["TB", "BT", "LR", "RL"])("%s: the first box is in line with the one it leads to, and the line is straight", (direction) => {
    const spec = figure(direction);
    const box = at(spec);
    const mid = direction === "TB" || direction === "BT" ? midX : midY;
    expect(mid(box("A"))).toBeCloseTo(mid(box("R")), 6);
    expect(mid(box("R"))).toBeCloseTo(mid(box("L")), 6);
    expect(route(spec, "A", "R")).toHaveLength(2);
  });

  it("boxes that follow a frame stand after it", () => {
    const spec = mermaidToDiagramSpec("flowchart LR\nsubgraph N[社内]\nR[入口] --> L[中継]\nend\nL --> X[倉庫]\nL --> Y[銀行]")!;
    const box = at(spec);
    for (const id of ["X", "Y"]) expect(box(id).x).toBeGreaterThan(box("N").x + box("N").w);
    expect((midY(box("X")) + midY(box("Y"))) / 2).toBeCloseTo(midY(box("L")), 6);
  });

  it("groups that no line enters from outside keep the layout engine's layout", () => {
    const spec = mermaidToDiagramSpec("flowchart LR\nsubgraph N[社内]\nR[入口] --> L[中継]\nend\nX[別の話]")!;
    expect(at(spec)("N")).toBeUndefined(); // only the nested layout places the frame itself
  });
});

describe("a dashed line between the two ends of a branch", () => {
  const LINK = "V -.->|管理| E";

  it.each(["TB", "LR"])("%s: the two stay side by side, joined by one straight line with room for its label", (direction) => {
    const spec = figure(direction, LINK);
    const box = at(spec);
    const [v, e] = [box("V"), box("E")];
    const down = direction === "TB";
    expect(down ? v.y : v.x).toBeCloseTo(down ? e.y : e.x, 6);
    const [p, q, ...rest] = route(spec, "V", "E");
    expect(rest).toEqual([]);
    expect(down ? p.y : p.x).toBeCloseTo(down ? q.y : q.x, 6);
    expect((down ? q.x - p.x : q.y - p.y) / v.scale).toBeGreaterThanOrEqual(0.5 - 1e-9);
  });

  it("shows in half a slide too, with readable texts, whichever way the figure runs there", () => {
    const spec = figure("LR", LINK);
    spec.nodes.find((n) => n.id === "L")!.label = "中継サーバー（監視なし）";
    const region = arrangedIn(spec, { x: 0.7, y: 1.8, w: 5.6, h: 4.4, textPt: 16 });
    const options = { omitTitle: true, useHeaderBar: false, region };
    const drawn = arrangedSpec(spec, region);
    const boxes = diagramNodeBoxes(drawn, options)!;
    const along = drawn.direction === "TB" ? "y" : "x";
    expect(boxes.get("V")![along]).toBeCloseTo(boxes.get("E")![along], 6);
    expect(boxes.get("V")![along]).toBeGreaterThan(boxes.get("L")![along]);
    expect(paintedExtent(spec, options)!.minFontPt).toBeGreaterThanOrEqual(10);
  });

  it("a solid line is still a step, and so is a dashed one past a box in between", () => {
    const solid = at(figure("TB", "V --> E"));
    expect(solid("E").y).toBeGreaterThan(solid("V").y + solid("V").h);
    const three = mermaidToDiagramSpec("flowchart TB\nL --> V\nL --> M\nL --> E\nV -.-> E")!;
    const box = at(three);
    expect(box("E").y).toBeGreaterThan(box("V").y + box("V").h);
  });

  it("there and back are two lines, and a box moved by hand keeps its line at both ends", () => {
    const both = figure("TB", "V -.-> E", "E -.-> V");
    expect(Math.abs(route(both, "V", "E")[0].y - route(both, "E", "V")[0].y)).toBeGreaterThan(0.05);
    const moved = figure("TB", "V -.-> E");
    const e = at(moved)("E");
    moved.nodes.find((n) => n.id === "E")!.override = { x: e.x, y: e.y + 0.5 };
    const pts = route(moved, "V", "E");
    for (const [i, q] of pts.slice(1).entries()) expect(Math.min(Math.abs(q.x - pts[i].x), Math.abs(q.y - pts[i].y))).toBeLessThan(1e-6);
    expect(pts[pts.length - 1].x).toBeCloseTo(e.x, 6);
  });
});
