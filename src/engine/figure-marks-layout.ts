/**
 * figure-marks-layout.ts — WHERE a figure's emphasis marks (#858, ADR-0044 D3) are drawn, and the ONE
 * painter that draws them. The PPTX export (placeholder-filler → paintToShapeXml), the preview / HTML /
 * MCP image (FigureMarksLayer → renderPaintToSvg) and deck-diagnostics all read slideMarkLayers, so a
 * mark lands in the same place everywhere and a reported problem is always about what is drawn (R8).
 *
 * Rules:
 *   - a mark's box is its x/y/w/h percentages of the box the figure is DRAWN in: for an image, the fitted
 *     rect (drawnImage — a letterboxed `contain` image's real picture area, not its placeholder box);
 *   - the outline is 3pt, unfilled: an ellipse for `circle`, a rounded box for `rect`;
 *   - a label is a filled chip of the same color with white bold text, set beside the mark (right, left,
 *     below, above: the first side where the chip fits inside the figure, else inside the slide), with an
 *     arrow from the chip to the middle of the mark's facing side;
 *   - the color is the emphasis color (EMPHASIS_COLOR, red): a mark is a "look here" sign, not a brand
 *     color, so it is the one exception to theme-only colors (ADR-0044 D3);
 *   - each mark is one PowerPoint group (outline + arrow + chip), so it moves as one object.
 *
 * Only body images carry marks for now (tables by cell and diagrams by node id are the next steps of #858).
 * Pure logic (R2).
 */
import type { DrawTarget, Box } from "./draw-target";
import { estTextWidth } from "./draw-target";
import type { FigureMark, SlideIR } from "./slide-schema";
import type { PlaceholderInfo } from "./template-loader";
import { figureRegions, imageRect, drawnImage, SLIDE_IN } from "./visual-placement";
import { MINOR_FONT_REF } from "./diagram-fonts";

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
export interface MarkLabel { text: string; box: Box; from: Pt; to: Pt; insideFigure: boolean; insideSlide: boolean }
export interface PlacedMark { mark: FigureMark; box: Box; label?: MarkLabel; insideFigure: boolean }
/** The marks of one figure, with the box they are measured against. */
export interface MarkLayer { figureBox: Box; marks: PlacedMark[] }

const inside = (b: Box, outer: Box) =>
  b.x >= outer.x - EPS && b.y >= outer.y - EPS && b.x + b.w <= outer.x + outer.w + EPS && b.y + b.h <= outer.y + outer.h + EPS;

/** The chip beside mark box `m`: the first side where it fits in the figure, else in the slide. */
function placeLabel(text: string, m: Box, figure: Box, slide: Box): MarkLabel {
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
  const inFig = sides.find((s) => inside(s.box, figure));
  const pick = inFig ?? sides.find((s) => inside(s.box, slide)) ?? sides[0];
  return { text, ...pick, insideFigure: !!inFig, insideSlide: inside(pick.box, slide) };
}

/** Place `marks` over a figure drawn in `figure` (inches). Pure. */
export function layoutMarks(marks: readonly FigureMark[], figure: Box, slide: Box = { x: 0, y: 0, ...SLIDE_IN }): PlacedMark[] {
  return marks.map((mark) => {
    const box = {
      x: figure.x + (mark.x / 100) * figure.w,
      y: figure.y + (mark.y / 100) * figure.h,
      w: (mark.w / 100) * figure.w,
      h: (mark.h / 100) * figure.h,
    };
    const label = mark.label ? placeLabel(mark.label, box, figure, slide) : undefined;
    return { mark, box, ...(label ? { label } : {}), insideFigure: inside(box, figure) };
  });
}

/** Every drawn figure's marks on this layout — the SAME placement the export / preview draw the figures
 *  by (figureRegions + imageRect + drawnImage, R8). Empty when the slide has no marks. */
export function slideMarkLayers(slide: SlideIR, layoutPlaceholders: readonly PlaceholderInfo[]): MarkLayer[] {
  const layers: MarkLayer[] = [];
  for (const r of figureRegions(slide, layoutPlaceholders)) {
    if (r.figure.kind !== "image" || !r.figure.marks?.length || !r.ph) continue;
    const box = imageRect(r.figure, r.ph);
    if (!box) continue;
    const figureBox = drawnImage(r.figure, box).rect;
    layers.push({ figureBox, marks: layoutMarks(r.figure.marks, figureBox) });
  }
  return layers;
}

/** Draw the layers (shared by the SVG preview and the PPTX export). `color` = the emphasis color. */
export function paintMarks(dt: DrawTarget, layers: readonly MarkLayer[], color: string = EMPHASIS_COLOR): void {
  for (const layer of layers) {
    for (const m of layer.marks) {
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

/** Never-silent checks on the marks as drawn (deck-diagnostics): a mark reaching outside its figure (it
 *  points at nothing there), and a label that found no room inside the figure (it covers the slide
 *  around it, or even runs off the slide). Read off the SAME layers export draws (R8). */
export function markProblems(layers: readonly MarkLayer[]): Array<{ id: "mark-outside-figure" | "mark-label-outside"; message: string }> {
  const out: Array<{ id: "mark-outside-figure" | "mark-label-outside"; message: string }> = [];
  const name = (m: FigureMark) => `${m.shape === "circle" ? "赤丸" : "赤枠"}（${m.x}% ${m.y}% ${m.w}% ${m.h}%）`;
  for (const layer of layers) {
    for (const m of layer.marks) {
      if (!m.insideFigure) out.push({ id: "mark-outside-figure", message: `${name(m.mark)}が画像の外にはみ出しています。位置と大きさは画像に対する % で、x+幅・y+高さが 100% 以内になるようにしてください` });
      if (m.label && !m.label.insideFigure) {
        const where = m.label.insideSlide ? "画像の外（周りの本文や図の上）に置かれます" : "スライドの外にはみ出します";
        out.push({ id: "mark-label-outside", message: `${name(m.mark)}のラベル「${m.label.text}」が画像の中に収まらず、${where}。ラベルを短くするか、印を画像の内側へ寄せてください` });
      }
    }
  }
  return out;
}
