/**
 * figure-box-text-1113.test.ts — the text in the boxes of a figure, and figures that belong together in a ```layout
 * block: a label keeps clear of a diamond's sides, a number in a box is larger than the name, "before" and "after" are
 * drawn in one size, and a row of steps stands above its columns of text.
 */
import { describe, it, expect } from "vitest";
import { DiagramSpecSchema, type DiagramSpec } from "../src/engine/schema";
import { loadYaml } from "../src/engine/yaml-io";
import type { Box, DrawTarget, FigureBox, TextRun } from "../src/engine/draw-target";
import { estTextWidth, wrapToWidth } from "../src/engine/draw-target";
import { diagramNodeBoxes, paintDiagram } from "../src/engine/diagram-painter";
import { isFigure, nodeTextFit } from "../src/engine/diagram-node-text";
import { layoutBlockFigures } from "../src/engine/layout-block-figures";
import { planLayoutBlock } from "../src/engine/layout-block-paint";

const spec = (yaml: string): DiagramSpec => DiagramSpecSchema.parse(loadYaml(yaml));
const FULL = { omitTitle: true, useHeaderBar: false };

function texts(s: DiagramSpec, region?: FigureBox): { runs: TextRun[]; box: Box; wrap: boolean }[] {
  const out: { runs: TextRun[]; box: Box; wrap: boolean }[] = [];
  const t: DrawTarget = {
    background() {}, shape() {}, wedge() {}, line() {}, beginGroup() {}, endGroup() {},
    text(runs, box, opts) { out.push({ runs, box, wrap: opts.wrap === true }); },
  };
  paintDiagram(t, s, { ...FULL, region });
  return out;
}

describe("a label in a diamond", () => {
  it.each(["届いてから14日以内か", "承認?", "金額が100万円を超えているか", "在庫がある"])("%s: every line stays inside the sides", (label) => {
    const s = spec(`type: flowchart\nnodes: [{id: a, label: "${label}", shape: diamond}, {id: b, label: 次へ}]\nedges: [{from: a, to: b}]`);
    const d = diagramNodeBoxes(s, FULL)!.get("a")!;
    const t = texts(s).find((x) => x.runs.map((r) => r.text).join("") === label)!;
    const pt = t.runs[0].fontSize;
    const lines = t.wrap ? wrapToWidth(label, t.box.w * 72 - 2, pt) : t.runs.map((r) => r.text);
    expect(pt).toBeGreaterThanOrEqual(8);
    const half = (lines.length * pt * 1.2) / 72 / 2; // how far the block of lines reaches from the middle
    for (const line of lines) expect(estTextWidth(line, pt) / 72, line).toBeLessThanOrEqual(d.w * (1 - (2 * half) / d.h) + 0.01);
    expect(lines.some((l) => /\d$/.test(l)), "a number is not cut from its unit").toBe(false);
  });
});

describe("a label in a plain box", () => {
  it("keeps its margins: in two lines or a little smaller, never from edge to edge", () => {
    for (const label of ["請求書を受け取る", "請求書を受け取って確かめる", "ネットワークセキュリティ監視"]) for (const w of [1.2, 1.5, 1.8, 2.1]) {
      const node = { ...spec(`type: flowchart\nnodes: [{id: a, label: ${label}}]`).nodes[0] };
      const fit = nodeTextFit(node, { x: 0, y: 0, w, h: 0.9 }, 16);
      const lines = fit.wrap ? wrapToWidth(label, fit.box.w * 72 - 2, fit.pt) : fit.lines;
      for (const l of lines) expect(estTextWidth(l, fit.pt) / 72, `${label} ${w}`).toBeLessThanOrEqual(w * 0.87);
    }
  });
});

describe("a number in a box", () => {
  it("what counts as a number", () => {
    expect(["−12%", "+9 %", "1,200万円", "▲3", "¥500", "3.5倍"].filter((x) => !isFigure(x))).toEqual([]);
    expect(["価格を決める", "2026年に開始する", "v2 API", "", "10-20"].filter(isFigure)).toEqual([]);
  });

  it("is larger than the name; a note on the name stays smaller", () => {
    const at = (sublabel: string): number[] =>
      texts(spec(`type: orgchart\nnodes: [{id: a, label: 利益, sublabel: "${sublabel}"}, {id: b, label: 売上}]\nedges: [{from: a, to: b}]`)).find((t) => t.runs.length === 2)!.runs.map((r) => r.fontSize);
    const [number, name] = at("−12%");
    expect(number).toBeGreaterThan(name);
    const [note, named] = at("価格を決める");
    expect(note).toBeLessThan(named);
  });
});

const BOX = { x: 0.8, y: 1.6, w: 11.7, h: 5 };
const OPTS = { basePt: 18 };
const flow = (dir: string, labels: string[], more = ""): string =>
  `type: flowchart\ndirection: ${dir}\n${more}nodes: [${labels.map((l, i) => `{id: n${i}, label: ${l}}`).join(", ")}]\nedges: [${labels.slice(1).map((_, i) => `{from: n${i}, to: n${i + 1}}`).join(", ")}]`;
const drawnBoxes = (src: string): Box[][] => layoutBlockFigures(src, BOX, OPTS).figures.map((f) => [...diagramNodeBoxes(spec(f.yaml), { ...FULL, region: f.region })!.values()]);
const pts = (src: string): number[] => layoutBlockFigures(src, BOX, OPTS).figures.flatMap((f) => texts(spec(f.yaml), f.region).flatMap((t) => t.runs.map((r) => r.fontSize)));

describe("figures side by side in a layout block", () => {
  const pair = (dir: string, more = ""): string => `<div style="display:flex; gap:20px">\n${[["担当", "係長", "課長", "部長"], ["担当", "課長"]]
    .map((l) => `<diagram style="flex:1; height:260px">\n${flow(dir, l, more)}\n</diagram>`).join("\n")}\n</div>`;

  it.each(["TB", "LR"])("%s: boxes and text of one size, both starting at the same edge", (dir) => {
    const [before, after] = drawnBoxes(pair(dir));
    for (const b of [...before, ...after]) {
      expect(b.w).toBeCloseTo(before[0].w, 3);
      expect(b.h).toBeCloseTo(before[0].h, 3);
    }
    if (dir === "TB") expect(after[0].y).toBeCloseTo(before[0].y, 3);
    else expect(after[0].x - BOX.w / 2).toBeCloseTo(before[0].x, 0);
    const sizes = pts(pair(dir));
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThan(0.05 * Math.max(...sizes));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(10);
  });

  it("a figure whose arrangement the author wrote keeps it", () => {
    const [before, after] = drawnBoxes(pair("TB", "layout: {node_width: 2.4}\n"));
    expect(after[0].w).toBeGreaterThan(before[0].w * 1.2);
  });
});

describe("a row of steps above columns of text", () => {
  const block = (style: string, columns = 4): string => `<diagram style="height:110px">\n${flow("LR", ["申し込み", "審査", "契約", "開通"])}\n</diagram>
<div style="display:grid; grid-template-columns:repeat(${columns}, 1fr); gap:20px; ${style}">\n${Array.from({ length: columns }, (_, i) => `<div><h3>${i}日</h3><p>説明</p></div>`).join("\n")}\n</div>`;
  const columnsOf = (src: string): Box[] => planLayoutBlock(src, BOX, OPTS).laid.kids[1].kids;

  it("each step starts where its column starts", () => {
    const [steps] = drawnBoxes(block("")), cols = columnsOf(block(""));
    steps.forEach((s, i) => expect(s.x).toBeCloseTo(cols[i].x, 2));
    expect(steps[3].x + steps[3].w).toBeLessThanOrEqual(BOX.x + BOX.w + 0.01);
  });

  it("over centred text, each step is centred on its column", () => {
    const src = block("text-align:center");
    const [steps] = drawnBoxes(src), cols = columnsOf(src);
    steps.forEach((s, i) => expect(s.x + s.w / 2).toBeCloseTo(cols[i].x + cols[i].w / 2, 2));
  });

  it("another number of columns leaves the figure as it was", () => {
    const { figures } = layoutBlockFigures(block("", 3), BOX, OPTS);
    expect(figures[0].region.arranged).toBeUndefined();
  });
});
