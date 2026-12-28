/**
 * layout-block-tighten.ts — how much of a ```layout block's room each part gets when it is short.
 *
 * What does not fit is drawn with smaller text AND smaller gaps, by one factor, so the block keeps its proportions
 * (gaps down to 70%, text down to 11pt). A figure keeps its size first: a figure cannot be read below a size, and the
 * text around it still has room to give way. So while a figure's smallest text is under READABLE_PT,
 *
 *  - the columns of a fixed width beside it are narrowed, never so far that a label on one line would wrap;
 *  - a figure in a column of a fixed width gets a wider one;
 *  - the text and the gaps around it get smaller.
 *
 * The first arrangement in which every figure is readable wins, the least change first; with none, the one with the
 * largest text in its figures. A block whose figures are readable is laid out as ever. At the end a column that cuts a
 * word of its label is widened (layout-block-labels), and the columns of text under a chart are put under its bars
 * (layout-block-under-chart), the texts beside sideways bars at them (layout-block-beside-chart). What still does not fit is reported (layout-block-paint, layout-block-figures). Pure (R2).
 */
import type { DiagramSpec } from "./schema";
import { parseDiagramYaml } from "./diagram-node-shrink";
import { READABLE_PT } from "./figure-arrange";
import { nodeTextPt } from "./figure-text";
import { arrangedIn } from "./figure-draw-region";
import { smallestText } from "./layout-block-figure-text";
import { lay, place, type Laid, type LayoutCtx } from "./layout-block-flex";
import type { LNode } from "./layout-block-parse";
import { standAtBars } from "./layout-block-beside-chart";
import { cutsLabel, widthsForLabels, withWidths } from "./layout-block-labels";
import { rowsUnderCharts, withRowPadding } from "./layout-block-under-chart";

type Block = LNode & { t: "box" };
type Box = { x: number; y: number; w: number; h: number };

/** The steps a block with too much in it is tightened by, and the smallest body text (pt) they may lead to. */
const TIGHTEN = [0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5, 0.45, 0.4];
const TIGHT_MIN_PT = 11;
/** Gaps stop here; on a template with very large text (28pt) only the text goes on getting smaller. */
const TIGHT_MIN_GAP = 0.7;
/** The height (inches) a chart is kept at while the text around it can still give way, and how far it does. */
const CHART_GOOD_H = 2.2;
const CHART_STEPS = 3;
/** How far the columns beside a figure are narrowed, and a figure's own column widened. */
const NARROW = [1, 0.9, 0.8, 0.7, 0.6];
const WIDEN = [1, 1.2, 1.4];
/** A narrower column costs the reader less than smaller text. */
const NARROW_COST = 0.4, WIDEN_COST = 0.1;
/** A whole word in a label is worth a figure whose smallest text is this (pt), a little under READABLE_PT. */
const LABEL_FIGURE_PT = 9;
/** Less than this out of the frame (3.6pt) is the estimate's rounding: nobody sees it. */
const OVER_IN = 0.05;
/** Sizes are compared to 1/20 inch. */
const SIZE_STEPS = 20;
/** Less gain than this (pt) is not worth a block that looks different from what was written. */
const MIN_GAIN_PT = 0.3;

const holds = (n: LNode, is: (d: LNode & { t: "diagram" }) => boolean): boolean => (n.t === "diagram" ? is(n) : n.t === "box" && n.children.some((c) => holds(c, is)));
const holdsChart = (n: LNode) => holds(n, (d) => /^\s*type:\s*(xychart|pie)\b/m.test(d.yaml));
const holdsFigure = (n: LNode) => holds(n, () => true);

/** The width a laid box needs so that none of its one-line texts and short labels wraps. */
function lineWidth(l: Laid, tight: number): number {
  if (cutsLabel(l)) return l.w;
  if (l.node.t !== "box") return l.node.t === "text" && (l.lines?.length ?? 0) > 1 ? 0 : l.natW;
  const st = l.node.style;
  const [, r, , left] = (st.pad ?? [0, 0, 0, 0]).map((v) => v * tight);
  const kids = l.kids.map((k) => (k.node.t !== "icon" && k.node.style.width !== undefined ? k.w : lineWidth(k, tight)));
  const gap = (st.gap ?? 0) * tight, row = st.display === "flex" && (st.dir ?? "row") === "row";
  const n = st.display === "grid" ? (st.cols ?? [1]).length : 1;
  const inner = row ? kids.reduce((a, b) => a + b, 0) + gap * Math.max(0, kids.length - 1) : Math.max(0, ...kids) * n + gap * (n - 1);
  return inner + left + r;
}

/** `root` with the fixed widths beside its figures multiplied by `narrow`, and those around a figure by `widen`. */
function reshaped(root: Block, narrow: number, widen: number, ctx: LayoutCtx): Block {
  const visit = (n: LNode): LNode => {
    if (n.t !== "box" || !holdsFigure(n)) return n;
    const row = n.style.display === "flex" && (n.style.dir ?? "row") === "row";
    return { ...n, children: n.children.map((c) => {
      const w = c.style.width, figure = holdsFigure(c);
      if (!row || w === undefined || c.t === "icon") return visit(c);
      const width = figure ? w * widen : Math.min(w, Math.max(w * narrow, lineWidth(lay(c, w, { ...ctx, issues: [] }), ctx.tight ?? 1) * 1.02));
      return visit({ ...c, style: { ...c.style, width } } as LNode);
    }) };
  };
  return visit(root) as Block;
}

type SpecOf = (yaml: string) => DiagramSpec | undefined;
type PtOf = (l: Laid) => number;
/** `specOf`: parseDiagramYaml, once per figure; `ptOf`: the smallest text (pt) in the figures of a laid block, measured
 *  once per figure and size (most of the tries give a figure a size it already had). */
function figureReader(): { specOf: SpecOf; ptOf: PtOf } {
  const specs = new Map<string, DiagramSpec | undefined>();
  const specOf: SpecOf = (yaml) => {
    if (!specs.has(yaml)) specs.set(yaml, parseDiagramYaml(yaml));
    return specs.get(yaml);
  };
  const pts = new Map<string, number>();
  const ptOf: PtOf = (l) => {
    if (l.node.t !== "diagram") return Math.min(Infinity, ...l.kids.map(ptOf));
    const { yaml } = l.node, [w, h] = [l.w, l.h].map((v) => Math.round(v * SIZE_STEPS) / SIZE_STEPS);
    const key = `${w}|${h}|${yaml}`;
    const spec = pts.has(key) ? undefined : specOf(yaml);
    if (!pts.has(key)) pts.set(key, spec ? smallestText(spec, arrangedIn(spec, { x: 0, y: 0, w, h })) : Infinity);
    return pts.get(key)!;
  };
  return { specOf, ptOf };
}

/** Whether a row of the block puts a column of a fixed width beside or around a figure: what reshaped() works on. */
const hasFixedColumn = (n: LNode): boolean =>
  n.t === "box" && holdsFigure(n) && ((n.style.display === "flex" && (n.style.dir ?? "row") === "row" && n.children.some((c) => c.t !== "icon" && c.style.width !== undefined)) || n.children.some(hasFixedColumn));

interface Tried { laid: Laid; basePt: number; tight: number; issues: LayoutCtx["issues"]; over: boolean }

/** Lay the whole block into `box` (the bound placeholder rect). `basePt` = the body text it was laid out with. */
export function layoutBlock(root: Block, box: Box, ctx: LayoutCtx): Laid & { basePt: number } {
  const only = root.children.length === 1 ? root.children[0] : undefined;
  // A drawing that is the whole block stands in the middle of the box, as a diagram of its own does.
  const solo = only?.t === "svg" && only.style.width === undefined && only.style.height === undefined;
  const node = solo ? { ...root, style: { ...root.style, justify: "center" as const } } : root;
  const { specOf, ptOf } = figureReader();
  const layNode = (n: Block, basePt: number, tight: number, chartH?: number): Tried => {
    const own: LayoutCtx = { ...ctx, basePt, tight, chartH, issues: [] };
    const laid = lay(n, box.w, own, {}, box.h);
    return { laid, basePt, tight, issues: own.issues, over: own.issues.some((i) => i.code === "overflow") };
  };
  const tryAt = (k: number, chartH?: number, narrow = 1, widen = 1): Tried => {
    const basePt = ctx.basePt * k, tight = Math.max(k, TIGHT_MIN_GAP);
    return layNode(narrow === 1 && widen === 1 ? node : reshaped(node, narrow, widen, { ...ctx, basePt, tight }), basePt, tight, chartH);
  };
  const steps = [1, ...TIGHTEN.filter((k) => ctx.basePt * k >= Math.min(TIGHT_MIN_PT, ctx.basePt))];
  const first = (ks: readonly number[], chartH?: number) => {
    for (const k of ks) { const t = tryAt(k, chartH); if (!t.over) return t; }
    return undefined;
  };
  const usual = (holdsChart(root) ? first(steps.slice(0, CHART_STEPS + 1), CHART_GOOD_H) : undefined) ?? first(steps) ?? tryAt(steps[steps.length - 1]);
  const tryChange = (c: Change) => tryAt(c.k, undefined, c.narrow, c.widen);
  const change = holdsFigure(root) ? remembered(JSON.stringify([root, box.w, box.h, ctx.basePt, ctx.fonts]), () => {
    const [narrows, widens] = hasFixedColumn(root) ? [NARROW, WIDEN] : [[1], [1]];
    return readableChange(usual, steps.flatMap((k) => narrows.flatMap((narrow) => widens.map((widen) => ({ k, narrow, widen })))), tryChange, ptOf);
  }) : undefined;
  let best = change ? tryChange(change) : usual;
  const widths = widthsForLabels(best.laid);
  if (widths.size) {
    const whole = layNode(withWidths(best.laid.node as Block, widths), best.basePt, best.tight);
    const worse = whole.issues.length > best.issues.length || ptOf(whole.laid) < Math.min(LABEL_FIGURE_PT, ptOf(best.laid));
    if (!worse) best = whole;
  }
  const pads = holdsChart(root) ? rowsUnderCharts(best.laid, specOf, best.tight, nodeTextPt(best.basePt)) : undefined;
  if (pads?.size) {
    const under = layNode(withRowPadding(best.laid.node as Block, pads), best.basePt, best.tight);
    if (!under.over || best.over) best = under;
  }
  ctx.issues.push(...best.issues.filter((i) => i.by === undefined || i.by > OVER_IN));
  const placed = place(best.laid, box.x, box.y);
  if (holdsChart(root)) standAtBars(placed, specOf, nodeTextPt(best.basePt));
  return { ...placed, basePt: best.basePt };
}

interface Change { k: number; narrow: number; widen: number }

/** The change that makes the figures readable, or undefined for the usual layout. */
function readableChange(usual: Tried, changes: readonly Change[], tryAt: (c: Change) => Tried, ptOf: PtOf): Change | undefined {
  let best: { t: Tried; pt: number; change?: Change } = { t: usual, pt: ptOf(usual.laid) };
  if (best.pt >= READABLE_PT) return undefined;
  const cost = (c: Change) => 1 - c.k + (1 - c.narrow) * NARROW_COST + (c.widen - 1) * WIDEN_COST;
  for (const change of [...changes].sort((a, b) => cost(a) - cost(b))) {
    const t = tryAt(change);
    if (t.over && !best.t.over) continue;
    const pt = ptOf(t.laid);
    if (pt > best.pt + MIN_GAIN_PT || (best.t.over && !t.over)) best = { t, pt, change };
    if (!t.over && pt >= READABLE_PT) break;
  }
  return best.change;
}

/** The changes found, by block and box: the preview, the export and the review lay the same block out again and again. */
const MEMORY = 200;
const found = new Map<string, Change | undefined>();
function remembered(key: string, find: () => Change | undefined): Change | undefined {
  if (!found.has(key)) {
    if (found.size >= MEMORY) found.delete(found.keys().next().value!);
    found.set(key, find());
  }
  return found.get(key);
}
