/**
 * flow-lines-1115.test.ts — the lines of a flowchart run at right angles, around the boxes that are not theirs, and side
 * by side when they go there and back (#1115); lanes, groups and lines stay inside the frame the figure is placed in,
 * with names that can be read (#1113). Measured on all bundled templates as the export places the figure.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { DiagramSpecSchema, type DiagramSpec } from "../src/engine/schema";
import { loadYaml } from "../src/engine/yaml-io";
import { parseMd } from "../src/engine/md-parser";
import type { Box, DrawTarget, FigureBox } from "../src/engine/draw-target";
import { paintDiagram } from "../src/engine/diagram-painter";
import { planLines } from "../src/engine/diagram-lines";
import { computeLayout, computeLayoutWithLanes } from "../src/engine/layout-engine";
import { planSlideFigures } from "../src/engine/slide-figure-ooxml";
import { figureRegions } from "../src/engine/visual-placement";
import { arrangedLayout } from "../src/engine/body-arrange-layout";
import { autoSelectLayout, findLayout, loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";

const spec = (yaml: string): DiagramSpec => DiagramSpecSchema.parse(loadYaml(yaml));
const flow = (direction: string, nodes: string, edges: string, more = ""): string =>
  `type: flowchart\ndirection: ${direction}\n${more}nodes: [${nodes}]\nedges: [${edges}]`;
const named = (ids: string): string => [...ids].map((c) => `{id: ${c}, label: 工程${c}}`).join(", ");

const ISSUE = (dir: string): string => flow(dir,
  "{id: s, label: 注文}, {id: a, label: 会員の確認}, {id: b, label: 金額の審査}, {id: c, label: 在庫の確認}, {id: e, label: 受付}, {id: x, label: 断る}",
  "{from: s, to: a}, {from: a, to: b}, {from: b, to: c}, {from: c, to: e}, {from: a, to: e, label: 常連は審査を省略, style: {dash: true}}, {from: b, to: x, label: 否認}");
const PAIR = (dir: string): string => flow(dir, named("abc"), "{from: a, to: b, label: 依頼}, {from: b, to: a, label: 回答}, {from: b, to: c}");

const linesOf = (s: DiagramSpec) => {
  const boxes = computeLayout(s);
  return { boxes, ...planLines(s, boxes, new Map()) };
};

describe("#1115 lines of a flowchart", () => {
  for (const dir of ["LR", "TB"]) {
    it.each([["a line past two steps", ISSUE(dir)], ["there and back", PAIR(dir)]])(`${dir}, %s: right angles only, no box crossed`, (_n, yaml) => {
      const s = spec(yaml);
      const { lines, boxes } = linesOf(s);
      expect(lines).toHaveLength(s.edges.length);
      for (const { edge, points } of lines) for (const [i, q] of points.slice(1).entries()) {
        const p = points[i], at = `${edge.from}->${edge.to}`;
        expect(Math.min(Math.abs(p.x - q.x), Math.abs(p.y - q.y)), at).toBeLessThan(1e-6);
        for (const b of boxes) if (b.nodeId !== edge.from && b.nodeId !== edge.to) {
          const crosses = Math.max(p.x, q.x) > b.x && Math.min(p.x, q.x) < b.x + b.w && Math.max(p.y, q.y) > b.y && Math.min(p.y, q.y) < b.y + b.h;
          expect(crosses, `${at} over ${b.nodeId}`).toBe(false);
        }
      }
    });

    it(`${dir}: the lines there and back are straight, parallel, and between the two boxes`, () => {
      const { lines } = linesOf(spec(PAIR(dir)));
      const [there, back] = lines.map((l) => l.points);
      expect(lines.slice(0, 2).map((l) => l.routeType)).toEqual(["direct", "direct"]); // both solid
      expect([there.length, back.length]).toEqual([2, 2]);
      const across = (p: { x: number; y: number }): number => (dir === "LR" ? p.y : p.x);
      expect(Math.abs(across(there[0]) - across(back[0]))).toBeGreaterThan(0.15);
    });
  }

  it("a figure whose own lines are fine keeps them, and a box moved by hand stays where it was put", () => {
    expect(linesOf(spec(flow("LR", named("abc"), "{from: a, to: b}, {from: b, to: c}"))).routed).toBe(false);
    const moved = spec(PAIR("LR"));
    moved.nodes[0].override = { x: 0.2 };
    expect(linesOf(moved).boxes.find((b) => b.nodeId === "a")!.x).toBeCloseTo(0.2, 6);
  });
});

const LANES = (dir: string): string => flow(dir,
  "{id: a, label: 請求書を受け取る, lane: l1}, {id: b, label: 内容を照合する, lane: l2}, {id: c, label: 承認する, lane: l3}, {id: d, label: 支払う, lane: l2}, {id: e, label: 記録する, lane: l1}",
  "{from: a, to: b}, {from: b, to: c}, {from: c, to: d}, {from: d, to: e}", "lanes: [{id: l1, label: 営業}, {id: l2, label: 経理}, {id: l3, label: 部長}]\n");
const TWO_LEVELS = flow("LR", "{id: a, label: 受付, group: web}, {id: b, label: 審査, group: api}, {id: c, label: 台帳, group: data}",
  "{from: a, to: b}, {from: b, to: c}", "groups: [{id: all, label: 社内}, {id: web, label: 窓口, parent: all}, {id: api, label: 処理, parent: all}, {id: data, label: 保管}]\n");
const GROUPS_BACK = flow("LR", "{id: a, label: 受付, group: core}, {id: b, label: 審査, group: core}, {id: c, label: 台帳, group: data}, {id: d, label: 承認?, shape: diamond}, {id: e, label: 完了}",
  "{from: a, to: b}, {from: b, to: c, label: 登録}, {from: b, to: d}, {from: d, to: e, label: はい}, {from: d, to: a, label: いいえ}", "groups: [{id: core, label: コア}, {id: data, label: データ}]\n");

const DIR = resolve(__dirname, "../public/templates/slide");
const templates: { name: string; tpl: TemplateData }[] = [];
beforeAll(async () => {
  for (const f of readdirSync(DIR).filter((x) => x.endsWith(".pptx"))) templates.push({ name: f, tpl: await loadTemplate(readFileSync(resolve(DIR, f))) });
});

/** The figure as the export places it, and the frame that the layout gives it. */
function placed(tpl: TemplateData, body: string, yaml: string): { spec: DiagramSpec; region?: FigureBox; frame: Box } {
  const slide = parseMd(`# 表紙\n\n---\n\n# 図\n\n${body}\n\n\`\`\`diagram\n${yaml}\n\`\`\`\n\n---\n\n# 終わり`).slides[1];
  const layout = arrangedLayout(slide, findLayout(tpl, autoSelectLayout(slide, 1, 3, buildCatalog(tpl)))!);
  const [fig] = planSlideFigures(slide, layout.placeholders).diagrams;
  const s = DiagramSpecSchema.parse(loadYaml(fig.yaml));
  return { spec: s, region: fig.region, frame: figureRegions(slide, layout.placeholders)[0].ph!.style };
}

/** Everything the figure draws: its outer bounds and its texts. */
function drawn(s: DiagramSpec, region?: FigureBox): { x0: number; y0: number; x1: number; y1: number; pt: Map<string, number> } {
  const xs: number[] = [], ys: number[] = [], pt = new Map<string, number>();
  const box = (b: Box): void => { xs.push(b.x, b.x + b.w); ys.push(b.y, b.y + b.h); };
  const t: DrawTarget = {
    background() {}, wedge() {}, beginGroup() {}, endGroup() {},
    shape(_k, b) { box(b); },
    line(a, b) { xs.push(a.x, b.x); ys.push(a.y, b.y); },
    text(runs, b) { box(b); pt.set(runs.map((r) => r.text).join("").replace(/\s/g, ""), Math.min(...runs.map((r) => r.fontSize))); },
  };
  paintDiagram(t, s, { omitTitle: true, useHeaderBar: false, region });
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), pt };
}

describe("#1113 lanes and groups stay in the frame of the figure", () => {
  const TEXT = "- 売上は前年を上回った\n- 新規の顧客が増えた\n- 解約は減っている";
  it.each([["lanes LR", LANES("LR")], ["lanes TB", LANES("TB")], ["groups of two levels", TWO_LEVELS], ["groups and a line back", GROUPS_BACK]])(
    "%s: alone and beside text, on every template, with readable names", (_n, yaml) => {
      const small: string[] = [];
      for (const { name, tpl } of templates) for (const body of ["", TEXT]) {
        const { spec: s, region, frame } = placed(tpl, body, yaml);
        const d = drawn(s, region), at = `${name} ${body ? "beside" : "alone"}`;
        const over = Math.max(frame.x - d.x0, frame.y - d.y0, d.x1 - frame.x - frame.w, d.y1 - frame.y - frame.h);
        expect(over, at).toBeLessThanOrEqual(0.11);
        for (const g of [...s.groups, ...s.lanes]) if ((d.pt.get(g.label) ?? 0) < 10) small.push(`${at} ${g.label} ${d.pt.get(g.label)}`);
      }
      expect(small).toEqual([]);
    });
});

describe("#1113 lanes keep the direction they were written in", () => {
  it.each(["LR", "TB"])("%s: on a slide of their own, on every template", (dir) => {
    for (const { name, tpl } of templates) expect(placed(tpl, "", LANES(dir)).region?.arranged?.direction ?? dir, name).toBe(dir);
  });
});

describe("#1113 lanes that hug their boxes (lane-pack)", () => {
  it.each(["LR", "RL", "TB", "BT"])("%s: every box stays in its lane, boxes keep their size, and a wide gap changes nothing", (dir) => {
    const wide = spec(LANES(dir)), tight = { ...wide, layout: { ...wide.layout, h_gap: 0.3 } };
    const a = computeLayoutWithLanes(wide), b = computeLayoutWithLanes(tight);
    expect(a.laneInfos.every((l) => l.mainEnd === undefined)).toBe(true);
    const flat = dir === "LR" || dir === "RL";
    for (const p of b.positions) {
      const was = a.positions.find((q) => q.nodeId === p.nodeId)!;
      expect([p.w, p.h]).toEqual([was.w, was.h]);
      const lane = b.laneInfos.find((l) => l.laneId === wide.nodes.find((n) => n.id === p.nodeId)!.lane)!;
      const [lo, size, along, len] = flat ? [p.y, p.h, p.x, p.w] : [p.x, p.w, p.y, p.h];
      expect(lo).toBeGreaterThan(lane.crossOrigin);
      expect(lo + size).toBeLessThan(lane.crossOrigin + lane.crossSize);
      expect(along + len).toBeLessThan(lane.mainEnd!);
      expect(along).toBeGreaterThan(flat ? 0.6 : 1.4 - 1e-6); // behind the names of the lanes
    }
  });
});
