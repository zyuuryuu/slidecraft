/**
 * nested-diagram-268.test.ts — frames inside frames (#268): a composite state, nested groups and a line that ends at a
 * `subgraph` are drawn as frames around what they hold, and no line runs over a box that is not its own.
 */
import { describe, it, expect } from "vitest";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { canSerializeToMermaid, diagramSpecToMermaid, diagramSpecToYaml } from "../src/engine/diagram-serialize";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { validateDiagramSpec, type DiagramSpec } from "../src/engine/schema";
import { computeLayout, SLIDE_H, SLIDE_W, type NodePosition } from "../src/engine/layout-engine";
import { isFrameNode, isNested, nestedRoutes } from "../src/engine/nested-layout";
import { paintedExtent } from "../src/engine/figure-painted-extent";
import { renderDiagramToSvg } from "../src/engine/svg-writer";

const ISSUE = `stateDiagram-v2
  [*] --> Active
  state Active {
    [*] --> Idle
    Idle --> Running : start
    Running --> Idle : stop
  }
  Active --> [*]`;

const TWO_DEEP = `stateDiagram-v2
  [*] --> Wait
  Wait --> Order : 注文
  state "注文の処理" as Order {
    [*] --> Check
    state "支払い" as Pay {
      [*] --> Due
      Due --> Due : 催促
      Due --> Paid : 入金
      Paid --> [*]
    }
    Check --> Pay
    Pay --> Check : 数量の変更
  }
  Order --> Cancel : 取り消し
  Order --> [*] : 完了
  Cancel --> [*]`;

const ACROSS = `stateDiagram-v2
  direction LR
  [*] --> Off
  Off --> On
  state On {
    [*] --> Ready
    Ready --> Busy
    Busy --> Error
    Error --> Ready : 復旧
  }
  On --> Off
  Ready --> Sleep : 10分
  Sleep --> Ready`;

const REGIONS = `stateDiagram-v2
  state A {
    [*] --> N1
    --
    [*] --> C1
  }
  A --> B`;

const SUBGRAPH = `flowchart LR
  A[申込] --> B
  subgraph B[審査]
    c[書類] --> d{可否}
    d -->|差し戻し| c
  end
  B --> E[契約]
  A -.->|既存客| E`;

const NESTED_YAML = `type: network
direction: LR
groups:
  - {id: g0, label: 本社}
  - {id: g1, label: 業務, parent: g0}
  - {id: g2, label: 記録, parent: g0}
nodes:
  - {id: s, label: 店舗}
  - {id: w, label: 受付, group: g1}
  - {id: a, label: 在庫, group: g1}
  - {id: d, label: 台帳, group: g2}
edges:
  - {from: s, to: w}
  - {from: w, to: a}
  - {from: a, to: d}`;

const flipped = (mmd: string, d: string) => mmd.replace("direction LR", `direction ${d}`);
const CASES: [string, DiagramSpec][] = [
  ["the issue's state diagram", mermaidToDiagramSpec(ISSUE)!],
  ["two levels", mermaidToDiagramSpec(TWO_DEEP)!],
  ["LR", mermaidToDiagramSpec(ACROSS)!],
  ["RL", mermaidToDiagramSpec(flipped(ACROSS, "RL"))!],
  ["BT", mermaidToDiagramSpec(flipped(ACROSS, "BT"))!],
  ["regions", mermaidToDiagramSpec(REGIONS)!],
  ["subgraph", mermaidToDiagramSpec(SUBGRAPH)!],
  ["nested groups in YAML", parseDiagramYaml(NESTED_YAML)!],
];

const at = (ps: NodePosition[]) => new Map(ps.map((p) => [p.nodeId, p]));
const inside = (a: NodePosition, b: NodePosition) => a.x > b.x && a.y > b.y && a.x + a.w < b.x + b.w && a.y + a.h < b.y + b.h;
const apart = (a: NodePosition, b: NodePosition) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

describe("Mermaid composite states", () => {
  const spec = mermaidToDiagramSpec(ISSUE)!;

  it("keep what they hold, with their own [*]", () => {
    expect(spec.groups).toEqual([{ id: "Active", label: "Active", style: { border: "#94A3B8", border_dash: false } }]);
    expect(spec.nodes.filter((n) => n.group === "Active").map((n) => n.id)).toEqual(["__start_Active", "Idle", "Running"]);
    expect(spec.nodes.filter((n) => !n.group).map((n) => n.id)).toEqual(["__start", "Active", "__end"]);
    expect(validateDiagramSpec(spec)).toEqual([]);
  });

  it("nest, and take their name from the declaration", () => {
    const two = mermaidToDiagramSpec(TWO_DEEP)!;
    expect(two.groups.map((g) => [g.id, g.label, g.parent])).toEqual([["Order", "注文の処理", undefined], ["Pay", "支払い", "Order"]]);
    expect(two.nodes.find((n) => n.id === "Check")?.group).toBe("Order");
    expect(two.nodes.find((n) => n.id === "Cancel")?.group).toBeUndefined();
  });

  it("give each region its own start", () => {
    const starts = mermaidToDiagramSpec(REGIONS)!.nodes.filter((n) => n.shape === "start");
    expect(starts.map((n) => n.group)).toEqual(["A", "A"]);
  });

  it("are ordinary states when nothing is in them", () => {
    const empty = mermaidToDiagramSpec("stateDiagram-v2\n  state A {\n  }\n  A --> B")!;
    expect(empty.groups).toEqual([]);
    expect(empty.nodes.map((n) => n.id)).toEqual(["A", "B"]);
  });

  it("are written back as they were read", () => {
    for (const mmd of [ISSUE, TWO_DEEP, ACROSS]) {
      const one = mermaidToDiagramSpec(mmd)!;
      expect(canSerializeToMermaid(one)).toBe(true);
      const two = mermaidToDiagramSpec(diagramSpecToMermaid(one))!;
      const sorted = (s: DiagramSpec) => ({
        direction: s.direction, groups: s.groups,
        nodes: [...s.nodes].sort((a, b) => a.id.localeCompare(b.id)),
        edges: s.edges.map((e) => `${e.from}>${e.to}:${e.label ?? ""}`).sort(),
      });
      expect(sorted(two)).toEqual(sorted(one));
    }
  });
});

describe("a subgraph that a line ends at", () => {
  const spec = mermaidToDiagramSpec(SUBGRAPH)!;
  it("is one frame, not a frame and a box", () => {
    expect(isFrameNode(spec, spec.nodes.find((n) => n.id === "B")!)).toBe(true);
    const svg = renderDiagramToSvg(spec, {});
    expect(svg.match(/>審査</g)).toHaveLength(1);
    expect(svg).not.toMatch(/>B</);
  });
  it("is written back once", () => {
    const mmd = diagramSpecToMermaid(spec);
    expect(mmd).not.toContain('B["B"]');
    expect(mermaidToDiagramSpec(mmd)!.groups).toEqual(spec.groups);
  });
  it("keeps the outer subgraph around the inner one", () => {
    const two = mermaidToDiagramSpec("flowchart TB\n  subgraph O[外]\n    subgraph I[内]\n      a --> b\n    end\n    c\n  end")!;
    expect(two.groups.map((g) => [g.id, g.parent])).toEqual([["O", undefined], ["I", "O"]]);
    expect(mermaidToDiagramSpec(diagramSpecToMermaid(two))!.groups).toEqual(two.groups);
  });
});

describe("what is not a frame", () => {
  it("a box that shares its id with the group it stands in, or has a name of its own", () => {
    const own = parseDiagramYaml("type: flowchart\ngroups: [{id: db, label: 保管}]\nnodes: [{id: db, label: db, group: db}, {id: x, label: x, group: db}]")!;
    const named = parseDiagramYaml("type: flowchart\ngroups: [{id: db, label: 保管}]\nnodes: [{id: db, label: 台帳}, {id: x, label: x, group: db}]")!;
    expect([isNested(own), isNested(named)]).toEqual([false, false]);
  });
  it("plain groups keep the layout they had", () => {
    expect(isNested(parseDiagramYaml("type: flowchart\ngroups: [{id: g, label: G}]\nnodes: [{id: a, label: a, group: g}]")!)).toBe(false);
  });
});

describe.each(CASES)("drawing: %s", (_name, spec) => {
  const positions = computeLayout(spec);
  const box = at(positions);
  const parent = (id: string) => spec.groups.find((g) => g.id === id)?.parent ?? spec.nodes.find((n) => n.id === id)?.group;
  const holds = (outer: string, inner: string): boolean => { for (let p = parent(inner); p; p = parent(p)) if (p === outer) return true; return false; };

  it("places every box and frame, each inside the frames that hold it and clear of all others", () => {
    expect(isNested(spec)).toBe(true);
    for (const id of [...spec.nodes, ...spec.groups].map((n) => n.id)) expect(box.has(id), id).toBe(true);
    for (const a of positions) for (const b of positions) {
      if (a === b) continue;
      if (holds(b.nodeId, a.nodeId)) expect(inside(a, b), `${a.nodeId} in ${b.nodeId}`).toBe(true);
      else if (!holds(a.nodeId, b.nodeId)) expect(apart(a, b), `${a.nodeId} / ${b.nodeId}`).toBe(true);
    }
  });

  it("draws every line at right angles, from box to box, over no other box", () => {
    const routes = nestedRoutes(spec, positions);
    expect(routes.size).toBe(spec.edges.length);
    for (const [e, points] of routes) {
      expect(points.length).toBeGreaterThan(1);
      points.slice(1).forEach((q, i) => {
        const p = points[i];
        expect(Math.min(Math.abs(p.x - q.x), Math.abs(p.y - q.y)), `${e.from}>${e.to}`).toBeLessThan(1e-6);
        for (const b of positions) {
          if ([e.from, e.to].some((id) => id === b.nodeId || holds(b.nodeId, id))) continue;
          const over = Math.max(p.x, q.x) > b.x + 1e-6 && Math.min(p.x, q.x) < b.x + b.w - 1e-6 && Math.max(p.y, q.y) > b.y + 1e-6 && Math.min(p.y, q.y) < b.y + b.h - 1e-6;
          expect(over, `${e.from}>${e.to} over ${b.nodeId}`).toBe(false);
        }
      });
      const touches = (id: string, p: { x: number; y: number }) => {
        const b = box.get(id)!;
        const dx = Math.min(Math.abs(p.x - b.x), Math.abs(p.x - b.x - b.w)), dy = Math.min(Math.abs(p.y - b.y), Math.abs(p.y - b.y - b.h));
        return Math.min(dx, dy) < 1e-6 && p.x > b.x - 1e-6 && p.x < b.x + b.w + 1e-6 && p.y > b.y - 1e-6 && p.y < b.y + b.h + 1e-6;
      };
      expect(touches(e.from, points[0]) && touches(e.to, points[points.length - 1]), `${e.from}>${e.to} ends`).toBe(true);
    }
  });

  it("stays on the slide, lines and labels included", () => {
    const e = paintedExtent(spec)!;
    expect(e.minX).toBeGreaterThanOrEqual(0);
    expect(e.minY).toBeGreaterThanOrEqual(0);
    expect(e.maxX).toBeLessThanOrEqual(SLIDE_W);
    expect(e.maxY).toBeLessThanOrEqual(SLIDE_H);
  });

  it("survives a trip through YAML", () => {
    expect(computeLayout(parseDiagramYaml(diagramSpecToYaml(spec))!)).toEqual(positions);
  });
});

it("a box moved by hand takes its frames along", () => {
  const spec = mermaidToDiagramSpec(TWO_DEEP)!;
  const moved: DiagramSpec = { ...spec, nodes: spec.nodes.map((n) => (n.id === "Paid" ? { ...n, override: { x: 11 } } : n)) };
  const box = at(computeLayout(moved));
  expect(box.get("Paid")!.x).toBe(11);
  expect(inside(box.get("Paid")!, box.get("Pay")!) && inside(box.get("Pay")!, box.get("Order")!)).toBe(true);
});
