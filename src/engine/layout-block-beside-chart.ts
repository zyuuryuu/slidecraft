/**
 * layout-block-beside-chart.ts — columns of short texts beside a bar chart with sideways bars, one text per bar, stand at
 * the bars.
 *
 * Such a column spreads its texts over its whole height (`justify-content: space-between`), and the chart also has its
 * axis and its legend in that height, so the texts drift away from their bars until one stands next to another bar's.
 * Here the last texts of the column, as many as there are bars, go to the middle of their bars; a heading above them
 * stays, and the chart starts lower when its first bar would stand beside the heading. A column of equal boxes that share
 * the height, each for as many bars, takes the height of the bars. Only heights and places change. Pure (R2).
 */
import type { DiagramSpec } from "./schema";
import type { FigureBox } from "./draw-target";
import { computeXychartLayout } from "./diagram-xychart";
import { EMBED_TOP, nativeChartRect } from "./pptx-native-chart";
import type { Laid } from "./layout-block-flex";

const isRow = (l: Laid) => l.node.t === "box" && l.node.style.display === "flex" && (l.node.style.dir ?? "row") === "row";
const isColumn = (l: Laid) => l.node.t === "box" && l.node.style.display === "flex" && l.node.style.dir === "column";

const ROUNDS = 6;
const NEAR = 0.005; // inches
const MIN_H = 1; // of the chart

interface Columns { texts: Laid[]; bands: Laid[] }

/** The columns beside `chart` that belong to its bars. */
function columnsOf(parents: readonly Laid[], n: number): Columns {
  const at = parents.findLastIndex(isRow);
  const beside = at < 0 ? [] : parents[at].kids.filter((k) => k !== parents[at + 1] && isColumn(k));
  return {
    texts: beside.filter((c) => c.node.t === "box" && c.node.style.justify === "space-between" && (c.kids.length === n || c.kids.length === n + 1)),
    bands: beside.filter((c) => c.kids.length > 1 && c.kids.length <= n && n % c.kids.length === 0 && c.kids.every((k) => k.node.t === "box" && (k.node.style.grow ?? 0) > 0 && k.node.style.grow === (c.kids[0].node.t === "box" ? c.kids[0].node.style.grow : 0))),
  };
}

/** The middles of the bars and the ends of the plot on the slide (inches). */
function barsOf(spec: DiagramSpec, region: FigureBox): { mid: number[]; top: number; bottom: number } | undefined {
  const at = nativeChartRect(spec, region);
  const lay = computeXychartLayout(spec, EMBED_TOP, region);
  if (!at || !lay.horizontal || lay.bars.length === 0) return undefined;
  const y = (v: number) => at.y + (v - lay.bbox.minY) * at.scale;
  return { mid: lay.xlabels.map((l) => y(l.y ?? 0)), top: y(lay.yTop), bottom: y(lay.yBot) };
}

interface Beside extends Columns { region: FigureBox; mid: number[]; top: number; bottom: number }

/** The box of a chart with such columns beside it, and where its bars are; undefined when the texts do not fit there. */
function besideAt(chart: Laid, parents: readonly Laid[], spec: DiagramSpec, textPt?: number): Beside | undefined {
  const n = spec.type === "xychart" ? spec.xychart?.categories.length ?? 0 : 0;
  const { texts, bands } = n > 1 ? columnsOf(parents, n) : { texts: [], bands: [] };
  if (texts.length === 0) return undefined;
  const heads = texts.filter((c) => c.kids.length > n).map((c) => c.kids[0].y + c.kids[0].h);
  let region: FigureBox = { x: chart.x, y: chart.y, w: chart.w, h: chart.h, textPt, pinned: true };
  const first = (bars: { mid: number[] }) => Math.max(0, ...heads.map((h) => h - (bars.mid[0] - Math.max(...texts.map((c) => c.kids[c.kids.length - n].h)) / 2)));
  let bars = barsOf(spec, region);
  for (let i = 0; bars && i < ROUNDS && first(bars) > NEAR; i++) { // the bars come closer together in a lower box
    const lower = first(bars);
    region = { ...region, y: region.y + lower, h: region.h - lower };
    bars = region.h > MIN_H ? barsOf(spec, region) : undefined;
  }
  if (!bars || bars.mid.length !== n) return undefined;
  const pitch = bars.mid[1] - bars.mid[0];
  const apart = (c: Laid) => c.kids.slice(-n).every((k, i, all) => i === 0 || (all[i - 1].h + k.h) / 2 <= pitch * 1.05);
  return texts.every(apart) ? { texts, bands, region, ...bars } : undefined;
}

/** The same, with the chart's usual text where larger text leaves too little between the bars. */
const besideChart = (chart: Laid, parents: readonly Laid[], spec: DiagramSpec, textPt?: number): Beside | undefined =>
  besideAt(chart, parents, spec, textPt) ?? (textPt ? besideAt(chart, parents, spec) : undefined);

/** The box of a chart whose bars stand at the texts beside it. `textPt`: the size of the text around it, as it is drawn with. */
export const chartBesideTexts = (chart: Laid, parents: readonly Laid[], spec: DiagramSpec, textPt?: number): FigureBox | undefined => besideChart(chart, parents, spec, textPt)?.region;

function move(l: Laid, dy: number): void {
  l.y += dy;
  l.kids.forEach((k) => move(k, dy));
}

/** Puts the texts and the boxes beside the charts of a placed block at their bars (changes `root`). */
export function standAtBars(root: Laid, specOf: (yaml: string) => DiagramSpec | undefined, textPt?: number): void {
  const visit = (l: Laid, parents: readonly Laid[]): void => {
    l.kids.forEach((k) => visit(k, [...parents, l]));
    const spec = l.node.t === "diagram" ? specOf(l.node.yaml) : undefined;
    const at = spec && besideChart(l, parents, spec, textPt);
    if (!at) return;
    const n = at.mid.length;
    for (const c of at.texts) c.kids.slice(-n).forEach((k, i) => move(k, at.mid[i] - k.y - k.h / 2));
    for (const c of at.bands) fitBand(c, at);
  };
  visit(root, []);
}

/** The boxes of `c` share the height of the plot; the one whose content would not fit keeps them all as they are. */
function fitBand(c: Laid, at: { top: number; bottom: number }): void {
  const m = c.kids.length;
  const gap = Math.max(0, c.kids[1].y - c.kids[0].y - c.kids[0].h);
  const pitch = (at.bottom - at.top) / m, h = pitch - gap;
  const content = (k: Laid) => (k.kids.length ? Math.max(...k.kids.map((q) => q.y + q.h)) - Math.min(...k.kids.map((q) => q.y)) : 0);
  if (c.kids.some((k) => content(k) > h)) return;
  c.kids.forEach((k, i) => {
    const inner = k.node.t === "box" && k.node.style.justify === "center" ? (h - k.h) / 2 : 0;
    move(k, at.top + i * pitch + gap / 2 - k.y);
    k.kids.forEach((q) => move(q, inner));
    k.h = h;
  });
}
