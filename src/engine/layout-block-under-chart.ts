/**
 * layout-block-under-chart.ts — a bar chart and the columns of text that explain its bars, one per bar, line up.
 *
 * The chart keeps room at its left for the numbers of its axis, so columns over the whole width drift away from the bars.
 *
 *  - A row right under the chart gets a padding that puts the middle of each column under the middle of its bar; the
 *    text is wrapped for the narrower columns and centred there unless the author aligned it (rowsUnderCharts).
 *  - In a table-like block (each row a label and its columns, one row a label and the chart) the columns are shared by
 *    several rows, so the chart moves: its axis numbers go into the room the short label leaves (chartOverColumns).
 *
 * Pure (R2).
 */
import type { DiagramSpec } from "./schema";
import { computeXychartLayout } from "./diagram-xychart";
import { EMBED_TOP, nativeChartRect } from "./pptx-native-chart";
import type { FigureBox } from "./draw-target";
import type { Laid } from "./layout-block-flex";
import type { LNode } from "./layout-block-parse";

const SAME = 0.02; // inches
const isRow = (l: Laid) => l.node.t === "box" && l.node.style.display === "flex" && (l.node.style.dir ?? "row") === "row";

/** The paddings (inches, before `tight`) of the rows to be put under a chart, by node. `textPt`: as for FigureBox. */
export function rowsUnderCharts(root: Laid, specOf: (yaml: string) => DiagramSpec | undefined, tight: number, textPt?: number): Map<LNode, [number, number]> {
  const out = new Map<LNode, [number, number]>();
  const visit = (l: Laid): void => {
    l.kids.forEach((k, i) => {
      const row = l.kids[i + 1];
      const column = l.node.t === "box" && !isRow(l) && l.node.style.display !== "grid";
      const pad = column && row && k.node.t === "diagram" ? padding(k, row, specOf(k.node.yaml), tight, textPt) : undefined;
      if (pad) out.set(row.node, pad);
      visit(k);
    });
  };
  visit(root);
  return out;
}

/** Where the plot of an upright bar chart starts and ends on the slide (inches). */
function plotOf(spec: DiagramSpec, region: FigureBox): { left: number; right: number } | undefined {
  const at = nativeChartRect(spec, region);
  const lay = computeXychartLayout(spec, EMBED_TOP, region);
  if (!at || lay.horizontal || lay.bars.length === 0) return undefined;
  const x = (v: number) => at.x + (v - lay.bbox.minX) * at.scale;
  return { left: x(lay.x0), right: x(lay.x1) };
}

/** Whether `row` is as many equal columns as the chart has categories, in a row as wide as the chart. */
function isColumnsOf(chart: Laid, row: Laid, spec: DiagramSpec): boolean {
  const st = row.node.t === "box" ? row.node.style : undefined, cols = row.kids;
  const n = spec.type === "xychart" ? spec.xychart?.categories.length ?? 0 : 0;
  if (!st || n < 2 || cols.length !== n || Math.abs(chart.w - row.w) > SAME) return false;
  return (st.display === "grid" ? st.cols?.length === n : isRow(row)) && cols.every((c) => Math.abs(c.w - cols[0].w) <= SAME);
}

function padding(chart: Laid, row: Laid, spec: DiagramSpec | undefined, tight: number, textPt?: number): [number, number] | undefined {
  if (!spec || row.node.t !== "box" || row.node.style.pad || !isColumnsOf(chart, row, spec)) return undefined;
  const plot = plotOf(spec, { x: 0, y: 0, w: chart.w, h: chart.h, textPt, pinned: true });
  if (!plot) return undefined;
  const half = ((row.node.style.gap ?? 0) * tight) / 2;
  const [left, right] = [plot.left + half, chart.w - plot.right + half];
  return left >= 0 && right >= 0 ? [left / tight, right / tight] : undefined;
}

/** `root` with those paddings. */
export function withRowPadding<N extends LNode>(root: N, pads: ReadonlyMap<LNode, [number, number]>): N {
  if (root.t !== "box") return root;
  const pad = pads.get(root);
  return { ...root, ...(pad ? { style: { textAlign: "center", ...root.style, pad: [0, pad[1], 0, pad[0]] } } : {}), children: root.children.map((c) => withRowPadding(c, pads)) };
}

/** The chart's frame may stand this far (inches) out of the block at the right: that part of it is empty. */
const RIGHT_REACH = 0.4;
const LABEL_GAP = 0.08;
const ROUNDS = 6;

/** The box of a chart whose bars stand at columns of text, below it or in a table around it. */
export function chartAtColumns(chart: Laid, parents: readonly Laid[], spec: DiagramSpec, textPt?: number): FigureBox | undefined {
  const siblings = parents[parents.length - 1]?.kids ?? [];
  const row = siblings[siblings.indexOf(chart) + 1];
  const plot = row && isColumnsOf(chart, row, spec) ? plotOf(spec, { x: 0, y: 0, w: chart.w, h: chart.h, textPt, pinned: true }) : undefined;
  const n = row?.kids.length ?? 0;
  const under = plot && [0, n - 1].every((i) => {
    const bar = chart.x + plot.left + ((i + 0.5) * (plot.right - plot.left)) / n;
    return Math.abs(row.kids[i].x + row.kids[i].w / 2 - bar) < 2 * SAME;
  });
  return under ? { x: chart.x, y: chart.y, w: chart.w, h: chart.h, textPt, pinned: true } : chartOverColumns(chart, parents, spec, textPt) ?? chartOverColumns(chart, parents, spec); // larger numbers on the axis may not fit beside the label
}

/** The box of a chart in a row "label, chart" whose neighbour rows are "label, one column per bar". */
function chartOverColumns(chart: Laid, parents: readonly Laid[], spec: DiagramSpec, textPt?: number): FigureBox | undefined {
  const [table, row] = parents.slice(-2);
  const n = spec.type === "xychart" ? spec.xychart?.categories.length ?? 0 : 0;
  if (n < 2 || !row || !isRow(row) || row.kids.length !== 2 || row.kids[1] !== chart) return undefined;
  const near = (a: number, b: number) => Math.abs(a - b) <= SAME;
  const at = table.kids.indexOf(row);
  const cols = [table.kids[at + 1], table.kids[at - 1]].filter((r) => r && isRow(r)).map((r) => r.kids.slice(1))
    .find((k) => k.length === n && near(k[0].x, chart.x) && near(k[n - 1].x + k[n - 1].w, chart.x + chart.w) && k.every((c) => near(c.w, k[0].w)));
  if (!cols) return undefined;
  const half = (cols[1].x - cols[0].x - cols[0].w) / 2;
  const want = { left: chart.x - half, right: chart.x + chart.w + half };
  let box: FigureBox = { x: chart.x, y: chart.y, w: chart.w, h: chart.h, textPt, pinned: true };
  for (let i = 0; i < ROUNDS; i++) { // the room for the numbers follows the size of the box, so it settles in a few rounds
    const plot = plotOf(spec, box);
    if (!plot) return undefined;
    const x = box.x + want.left - plot.left, end = box.x + box.w + want.right - plot.right;
    box = { ...box, x, w: end - x };
  }
  const label = row.kids[0];
  return box.x >= label.x + textW(label) + LABEL_GAP && box.x + box.w <= chart.x + chart.w + RIGHT_REACH ? box : undefined;
}

/** The width of the widest line of text in `l`. */
const textW = (l: Laid): number => (l.node.t === "text" ? Math.min(l.natW, l.w) : l.node.t === "box" && l.kids.length > 0 ? Math.max(...l.kids.map(textW)) : l.w);
