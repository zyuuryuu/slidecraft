/**
 * figure-marks-layout.ts — WHERE a figure's emphasis marks (#858, ADR-0044 D3) are drawn, and the ONE
 * painter that draws them. The PPTX export (placeholder-filler → paintToShapeXml), the preview / HTML /
 * MCP image (FigureMarksLayer → renderPaintToSvg) and deck-diagnostics all read slideMarkLayers, so a
 * mark lands in the same place everywhere and a reported problem is always about what is drawn (R8).
 *
 * Rules:
 *   - a mark BY TARGET sits on that target as the figure draws it: a table cell (or range) at the rect
 *     tableCellRects gives — the export's column widths and row heights (a rect on the cell, a circle a
 *     little larger so it encloses the text); `cell="文字"` finds the cell by its visible text (an exact
 *     match first, else the first cell containing it);
 *   - a mark BY PERCENT is its x/y/w/h of the box the figure is DRAWN in: for an image, the fitted rect
 *     (drawnImage — a letterboxed `contain` image's real picture area, not its placeholder box); for a
 *     table, its box;
 *   - a target that does not exist (no such cell / text) is not drawn and is reported (mark-target-missing);
 *   - the outline is 3pt, unfilled: an ellipse for `circle`, a rounded box for `rect`;
 *   - a label is a filled chip of the same color with white bold text, set beside the mark (right, left,
 *     below, above: the first side where the chip fits inside the figure, else inside the slide), with an
 *     arrow from the chip to the middle of the mark's facing side;
 *   - the color is the emphasis color (EMPHASIS_COLOR, red): a mark is a "look here" sign, not a brand
 *     color, so it is the one exception to theme-only colors (ADR-0044 D3);
 *   - each mark is one PowerPoint group (outline + arrow + chip), so it moves as one object.
 *
 * Body images, tables and diagrams carry marks (a diagram's `node=id` placement: figure-marks-diagram.ts).
 * Pure logic (R2).
 */
import type { DrawTarget, Box } from "./draw-target";
import { estTextWidth } from "./draw-target";
import type { FigureMark, SlideIR, TableBlock } from "./slide-schema";
import { tableCellRects, tableCellTextRects, tableFit, type TableBox } from "./table-layout";
import { markCellRange } from "./table-marks";
import { barColumns, tableAligns } from "./table-visuals";
import type { PlaceholderInfo } from "./template-loader";
import { figureDrawRegion } from "./figure-draw-region";
import { figureRegions, imageRect, drawnImage, SLIDE_IN } from "./visual-placement";
import { MINOR_FONT_REF } from "./diagram-fonts";
import { markLine } from "./figure-marks";
import { diagramResolver } from "./figure-marks-diagram";

/** The default emphasis color (hex, no #) — a strong red that reads on screenshots and white slides. */
export const EMPHASIS_COLOR = "D32F2F";
/** Outline / arrow widths (pt) and the label's font size (pt). */
export const MARK_LINE_PT = 3;
export const MARK_ARROW_PT = 2;
export const MARK_LABEL_PT = 14;
const LABEL_PAD_X = 0.14; // chip side padding (in) — PowerPoint's own 0.1in text inset fits inside it
const LABEL_H = (MARK_LABEL_PT * 1.7) / 72;
const LABEL_GAP = 0.3; // mark ↔ chip distance (in), the arrow's length
const EPS = 1e-6;

type Pt = { x: number; y: number };
export interface MarkLabel { text: string; box: Box; from: Pt; to: Pt; insideFigure: boolean; insideSlide: boolean; /** No side was free: it hides other text of the figure, or another mark. */ covers: boolean }
/** A mark placed over its figure — or, when its target does not exist, only the reason (`missing`). */
export interface PlacedMark { mark: FigureMark; box?: Box; missing?: string; label?: MarkLabel; insideFigure: boolean }
/** Where a mark goes on one figure: its box, or why it has none. */
export type MarkResolver = (mark: FigureMark) => Box | { missing: string };
/** The marks of one figure, with the box they are measured against. */
export interface MarkLayer { figureBox: Box; marks: PlacedMark[] }

const inside = (b: Box, outer: Box) =>
  b.x >= outer.x - EPS && b.y >= outer.y - EPS && b.x + b.w <= outer.x + outer.w + EPS && b.y + b.h <= outer.y + outer.h + EPS;

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;

/** The chip beside mark box `m`: the first side (right, left, below, above) that stays inside `bounds`
 *  and covers none of the `obstacles` (other content of the figure: a table's other cell texts); then the one
 *  inside bounds that covers least; then one inside the slide. */
function placeLabel(text: string, m: Box, bounds: Box, slide: Box, obstacles: readonly Box[]): MarkLabel {
  const w = estTextWidth(text, MARK_LABEL_PT) / 72 + 2 * LABEL_PAD_X;
  const h = LABEL_H;
  const cx = m.x + m.w / 2;
  const cy = m.y + m.h / 2;
  const sides: Array<{ box: Box; from: Pt; to: Pt }> = [
    { box: { x: m.x + m.w + LABEL_GAP, y: cy - h / 2, w, h }, from: { x: m.x + m.w + LABEL_GAP, y: cy }, to: { x: m.x + m.w, y: cy } },
    { box: { x: m.x - LABEL_GAP - w, y: cy - h / 2, w, h }, from: { x: m.x - LABEL_GAP, y: cy }, to: { x: m.x, y: cy } },
    { box: { x: cx - w / 2, y: m.y + m.h + LABEL_GAP, w, h }, from: { x: cx, y: m.y + m.h + LABEL_GAP }, to: { x: cx, y: m.y + m.h } },
    { box: { x: cx - w / 2, y: m.y - LABEL_GAP - h, w, h }, from: { x: cx, y: m.y - LABEL_GAP }, to: { x: cx, y: m.y } },
  ];
  const others = obstacles.filter((o) => !overlaps(o, m)); // the target's own content is meant to be covered
  // The texts' widths are estimates: a chip that would just touch one is not clear of it.
  const near = others.map((o) => ({ x: o.x - NEXT_TEXT_IN, y: o.y, w: o.w + 2 * NEXT_TEXT_IN, h: o.h }));
  const hidden = ({ box: b }: { box: Box }) => near.reduce((sum, o) => sum + (overlaps(o, b) ? (Math.min(o.x + o.w, b.x + b.w) - Math.max(o.x, b.x)) * (Math.min(o.y + o.h, b.y + b.h) - Math.max(o.y, b.y)) : 0), 0);
  const pick = sides.filter((s) => inside(s.box, bounds)).reduce<(typeof sides)[number] | undefined>((a, s) => (!a || hidden(s) < hidden(a) ? s : a), undefined)
    ?? sides.find((s) => inside(s.box, slide))
    ?? sides[0];
  return { text, ...pick, insideFigure: inside(pick.box, bounds), insideSlide: inside(pick.box, slide), covers: others.some((o) => overlaps(o, pick.box)) };
}

/** A mark's box by percent of `figure` (the drawn box). */
export function percentResolver(figure: Box): MarkResolver {
  return (mark) => {
    if (mark.x === undefined || mark.y === undefined || mark.w === undefined || mark.h === undefined) {
      return { missing: "画像には cell= は使えません。x y 幅 高さ を % で書いてください" };
    }
    return { x: figure.x + (mark.x / 100) * figure.w, y: figure.y + (mark.y / 100) * figure.h, w: (mark.w / 100) * figure.w, h: (mark.h / 100) * figure.h };
  };
}

const CIRCLE_PAD = { x: 0.12, y: 0.08 }; // an ellipse around text: room so its curve clears the glyphs
const CIRCLE_MIN_PAD = 0.05;
const NEXT_TEXT_IN = 0.06; // clear space between the outline and the next cell's text
const SQRT2 = Math.SQRT2; // the ellipse that passes through a box's corners is √2 × the box

/** A mark's box on a table drawn in `box`: by cell / range / text, else by percent of the table. A rect
 *  sits on the cells; a circle encloses the cells' TEXT (where the export writes it in the cell), so a
 *  left-aligned value is inside the ellipse instead of at its edge. Obstacles = every cell's text. */
export function tableResolver(table: TableBlock, at: Box & TableBox): { resolve: MarkResolver; figure: Box; obstacles: Box[] } {
  const box = { ...at, bars: barColumns(table) };
  const rects = tableCellRects(table.rows, box);
  const texts = tableCellTextRects(table.rows, table.header, box, tableAligns(table));
  const last = rects[rects.length - 1]?.[0];
  const drawnH = last ? last.y + last.h - box.y : box.h; // grown rows run below the box, a roomy table ends above its foot (#949)
  const figure = { x: box.x, y: box.y, w: box.w, h: tableFit(table.rows, box).roomy ? drawnH : Math.max(box.h, drawnH) };
  const union = (list: Box[]): Box => {
    const x = Math.min(...list.map((b) => b.x));
    const y = Math.min(...list.map((b) => b.y));
    return { x, y, w: Math.max(...list.map((b) => b.x + b.w)) - x, h: Math.max(...list.map((b) => b.y + b.h)) - y };
  };
  const resolve: MarkResolver = (mark) => {
    const range = markCellRange(table, mark);
    if (range === null) return percentResolver(figure)(mark);
    if (range === undefined) return { missing: `「${mark.text}」を含むセルがありません` };
    const { r1, c1, r2, c2 } = range;
    if (r2 >= rects.length || c2 >= (rects[0]?.length ?? 0)) {
      return { missing: `${r2 >= rects.length ? `${r2 + 1} 行目` : `${c2 + 1} 列目`}がありません（表は ${rects.length} 行 × ${rects[0]?.length ?? 0} 列）` };
    }
    const pick = <T,>(grid: T[][]) => grid.slice(r1, r2 + 1).flatMap((row) => row.slice(c1, c2 + 1));
    if (mark.shape === "rect") return union(pick(rects));
    const t = union(pick(texts));
    const cells = union(pick(rects));
    const w = Math.min((t.w + 2 * CIRCLE_PAD.x) * SQRT2, cells.w + 2 * CIRCLE_PAD.x);
    const h = Math.min((t.h + 2 * CIRCLE_PAD.y) * SQRT2, cells.h + 2 * CIRCLE_PAD.y);
    // Beside a neighbouring value the circle gives way on that side: "72%" at the right end of a wide cell, "95%" next to it.
    const beside = texts.slice(r1, r2 + 1).flatMap((row) => row.filter((b, c) => b.w > 0 && (c < c1 || c > c2)));
    // In the first / last column it ends, line and all, at the table's edge.
    const room = (gaps: number[], toEdge: number) =>
      Math.max(Math.min((w - t.w) / 2, toEdge - MARK_LINE_PT / 144, ...gaps.filter((g) => g >= 0).map((g) => g - NEXT_TEXT_IN)), CIRCLE_MIN_PAD);
    const left = room(beside.map((b) => t.x - (b.x + b.w)), t.x - figure.x);
    const right = room(beside.map((b) => b.x - (t.x + t.w)), figure.x + figure.w - (t.x + t.w));
    return { x: t.x - left, y: t.y + t.h / 2 - h / 2, w: left + t.w + right, h };
  };
  return { resolve, figure, obstacles: texts.flat().filter((b) => b.w > 0) };
}

/** Pointed at a cell / text / node: the box follows the target and pads it, so at the figure's edge it may
 *  reach slightly past the figure — it still points at the target, unlike a stray percent box. */
const byTarget = (m: FigureMark) => !!m.cell || m.text !== undefined || m.node !== undefined;

/** Place `marks` over a figure drawn in `figure` (inches). `resolve` says where each goes (default: by
 *  percent of `figure`); a label stays inside `labelBounds` (default: the figure) and off `obstacles` when
 *  it can. Pure. */
export function layoutMarks(
  marks: readonly FigureMark[],
  figure: Box,
  opts: { resolve?: MarkResolver; labelBounds?: Box; obstacles?: readonly Box[]; slide?: Box } = {},
): PlacedMark[] {
  const slide = opts.slide ?? { x: 0, y: 0, ...SLIDE_IN };
  const resolve = opts.resolve ?? percentResolver(figure);
  const boxes = marks.map((mark) => resolve(mark));
  const placedLabels: Box[] = [];
  return marks.map((mark, i) => {
    const r = boxes[i];
    if ("missing" in r) return { mark, missing: r.missing, insideFigure: false };
    // A label also keeps off the OTHER marks and the labels placed before it.
    const others = boxes.filter((b, j): b is Box => j !== i && !("missing" in b));
    const label = mark.label ? placeLabel(mark.label, r, opts.labelBounds ?? figure, slide, [...(opts.obstacles ?? []), ...others, ...placedLabels]) : undefined;
    if (label) placedLabels.push(label.box);
    return { mark, box: r, ...(label ? { label } : {}), insideFigure: byTarget(mark) || inside(r, figure) };
  });
}

/** Every drawn figure's marks on this layout — the SAME placement the export / preview draw the figures
 *  by (figureRegions + imageRect + drawnImage / the table's box + tableCellRects, R8). Empty when the slide
 *  has no marks. */
export function slideMarkLayers(slide: SlideIR, layoutPlaceholders: readonly PlaceholderInfo[]): MarkLayer[] {
  const layers: MarkLayer[] = [];
  for (const r of figureRegions(slide, layoutPlaceholders)) {
    const f = r.figure;
    if (f.kind === "code" || !f.marks?.length) continue;
    if (f.kind === "diagram" || f.kind === "mermaid") {
      if (!r.solo && !r.ph) continue; // not drawn (figure-dropped reports it)
      const d = diagramResolver(f, figureDrawRegion(r));
      const slideBox = { x: 0, y: 0, ...SLIDE_IN };
      if ("missing" in d) {
        layers.push({ figureBox: slideBox, marks: f.marks.map((mark) => ({ mark, missing: d.missing, insideFigure: false })) });
      } else {
        layers.push({ figureBox: d.figure, marks: layoutMarks(f.marks, d.figure, { resolve: d.resolve, labelBounds: slideBox, obstacles: d.obstacles }) });
      }
      continue;
    }
    if (!r.ph) continue;
    if (f.kind === "table") {
      // A table's labels may sit anywhere on the slide (around the table), clear of its cell texts.
      const t = tableResolver(f, r.ph.style);
      layers.push({ figureBox: t.figure, marks: layoutMarks(f.marks, t.figure, { resolve: t.resolve, labelBounds: { x: 0, y: 0, ...SLIDE_IN }, obstacles: t.obstacles }) });
      continue;
    }
    const box = imageRect(f, r.ph);
    if (!box) continue;
    const figureBox = drawnImage(f, box).rect;
    layers.push({ figureBox, marks: layoutMarks(f.marks, figureBox) });
  }
  return layers;
}

/** Draw the layers (shared by the SVG preview and the PPTX export). `color` = the emphasis color. */
export function paintMarks(dt: DrawTarget, layers: readonly MarkLayer[], color: string = EMPHASIS_COLOR): void {
  for (const layer of layers) {
    for (const m of layer.marks) {
      if (!m.box) continue; // a missing target is reported, not drawn
      dt.beginGroup(); // one movable object per mark
      dt.shape(m.mark.shape === "circle" ? "oval" : "rounded_rect", m.box, { fill: null, line: { color, width: MARK_LINE_PT } });
      if (m.label) {
        dt.line(m.label.from, m.label.to, { color, width: MARK_ARROW_PT, arrow: true });
        dt.shape("rounded_rect", m.label.box, { fill: color });
        dt.text([{ text: m.label.text, fontSize: MARK_LABEL_PT, fontFace: MINOR_FONT_REF, color: "FFFFFF", bold: true }], m.label.box, { align: "center", valign: "middle" });
      }
      dt.endGroup();
    }
  }
}

/** Never-silent checks on the marks as drawn (deck-diagnostics): a target that does not exist (not
 *  drawn), a percent mark reaching outside its figure (it points at nothing there), and a label that found no room
 *  inside the figure (it covers the slide around it, or even runs off the slide). Read off the SAME layers
 *  export draws (R8). */
export type MarkProblemId = "mark-target-missing" | "mark-outside-figure" | "mark-label-outside" | "mark-label-covers";
export function markProblems(layers: readonly MarkLayer[]): Array<{ id: MarkProblemId; message: string }> {
  const out: Array<{ id: MarkProblemId; message: string }> = [];
  const name = (m: FigureMark) => `${m.shape === "circle" ? "赤丸" : "赤枠"}（${markLine(m).replace(/^<!-- mark: \S+ | -->$/g, "")}）`;
  for (const layer of layers) {
    for (const m of layer.marks) {
      if (m.missing) {
        out.push({ id: "mark-target-missing", message: `${name(m.mark)}は描けません: ${m.missing}` });
        continue;
      }
      if (!m.insideFigure) out.push({ id: "mark-outside-figure", message: `${name(m.mark)}が図の外にはみ出しています。% で書くときは x+幅・y+高さが 100% 以内になるようにしてください` });
      if (m.label?.covers) out.push({ id: "mark-label-covers", message: `${name(m.mark)}のラベル「${m.label.text}」を置く空きが無く、隣の文字を隠します。ラベルを外して本文に書くか、短くしてください` });
      if (m.label && !m.label.insideFigure) {
        const where = m.label.insideSlide ? "図の外（周りの本文や図の上）に置かれます" : "スライドの外にはみ出します";
        out.push({ id: "mark-label-outside", message: `${name(m.mark)}のラベル「${m.label.text}」が図の中に収まらず、${where}。ラベルを短くするか、印を図の内側へ寄せてください` });
      }
    }
  }
  return out;
}
