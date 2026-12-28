/**
 * diagram-pie.ts — Pie-chart layout + painter (a "second engine" like
 * diagram-timeline / diagram-quadrant). Slices are nodes (label + value); each
 * is drawn as a native wedge (DrawTarget.wedge → PPTX `pie` shape + preview SVG
 * path) with a % label, plus a colour-swatch legend. WYSIWYG, not an image.
 *
 * Pure logic (R2): no DOM / Tauri.
 */

import type { DiagramSpec } from "./schema";
import { type ThemeConfig, bareTextColor } from "./theme";
import { chartLayoutSize, estTextWidth, FIT_PAD, fitTransform, type DrawTarget } from "./draw-target";
import { partColors, type Accents } from "./chart-own-colors";
import { BUILTIN_SERIES, dimSet } from "./series-colors";
import type { PathSeg } from "./svg-path-geom";
import { contrastRatio } from "./contrast";
import { SLIDE_W, SLIDE_H } from "./layout-engine";
import { TEXT_SCALE, textRoom } from "./figure-text";
import { sliceTexts } from "./xychart-data";

// Distinct, dark-theme-friendly slice colours (cycled), used when there is no template to take them from.
export const PIE_COLORS = BUILTIN_SERIES;

/** #923: ink for the text ON a slice — white or the theme's dark ink, whichever contrasts more with that slice.
 *  Shared by the painter (PPTX shapes + preview) and the native chart's data labels. */
export function pieLabelInk(sliceColor: string, theme: ThemeConfig): string {
  const dark = `#${theme.palette.dark_text.replace(/^#/, "")}`;
  return contrastRatio(dark, sliceColor) > contrastRatio("#FFFFFF", sliceColor) ? dark : "#FFFFFF";
}

/** #1062: a doughnut's hole, as a share of the radius (the native chart's holeSize too). */
export const HOLE = 0.58;
/** A small ring without a text in its hole is thicker, so that its numbers fit on it. */
const SMALL_HOLE = 0.38;
const SMALL_R = 0.9;
export const holeShare = (spec: DiagramSpec, r: number): number => (r < SMALL_R && !spec.pie?.center ? SMALL_HOLE : HOLE);
/** Room for the value and the share, one over the other, on a slice. */
export const roomForBoth = (spec: DiagramSpec, r: number): boolean => r >= (isDoughnut(spec) ? 1.1 : SMALL_R);
export const isDoughnut = (spec: DiagramSpec): boolean => spec.pie?.style === "doughnut";
export const isSliceDim = (spec: DiagramSpec, label: string): boolean => !!spec.pie?.highlight?.length && !spec.pie.highlight.includes(label);

/** The text in the hole: a large first line, smaller ones after it, sized so that the widest line fits with air on
 *  both sides (a program that draws the hole at 50% whatever the file says still leaves it clear). */
export function centerText(spec: DiagramSpec, r: number): { text: string; pt: number }[] {
  if (!isDoughnut(spec) || !spec.pie?.center) return [];
  const lines = spec.pie.center.split("\n").map((l) => l.trim()).filter(Boolean);
  const share = (i: number) => (i === 0 ? 1 : 0.5);
  const widest = Math.max(...lines.map((l, i) => estTextWidth(l, 1) * share(i)));
  const height = lines.reduce((h, _, i) => h + 1.2 * share(i), 0);
  const pt = Math.min(32, (2 * r * HOLE * 0.6 * 72) / widest, (2 * r * HOLE * 0.7 * 72) / height);
  return lines.map((text, i) => ({ text, pt: Math.max(7, pt * share(i)) }));
}

export interface PieLayout {
  /** #1062: a doughnut's inner radius and the text inside it. */
  hole?: { r: number; lines: { text: string; pt: number }[] };
  cx: number;
  cy: number;
  r: number;
  slices: { startDeg: number; endDeg: number; midDeg: number; color: string; dim?: boolean; label: string; value: number; pct: number }[];
  legendX: number;
  legendY: number;
  legendStep: number;
  /** Size of the numbers on the slices. */
  valuePt: number;
  /** One legend row's box per slice (swatch + text), in slice order. */
  legend: { x: number; y: number; w: number }[];
  /** #957: the legend sits under the pie (a narrow region), not to its right. */
  legendBelow: boolean;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

/** #957: a region at least this wide for its height takes more legend columns on the right, and keeps the full-slide
 *  arrangement (pie left, legend right) where that draws the text as large (#964). Every bundled two-box layout is narrower (up to 1.61) and every full-width
 *  body, solo pies included, wider. */
const WIDE_REGION = 1.7;
const TEXT_PT = 10;
const SWATCH_W = 0.28; // swatch + the gap before its text
const LEGEND_ROW = 0.3;
const LEGEND_GAP = 0.3; // pie → legend, and between legend columns
const RIM = 0.1; // room around the circle
const MIN_R = 0.9; // the smallest pie worth drawing before the whole figure is shrunk instead
/** In a low region a smaller one, down to where its numbers just fit: shrinking the figure would shrink its text as well. */
const LOW_MIN_R = 0.58;

const legendTexts = (slices: readonly { label: string; value: number }[]): string[] => {
  const amounts = sliceTexts(slices.map((s) => s.value));
  return slices.map((s, i) => `${s.label}  ${amounts[i]}`);
};

/** #957: the pie and its legend arranged for a region of size `fit`, so the fit keeps the text near full size (as
 *  KPI #893, xychart / radar #918). The legend goes under the pie in one or two columns, or to its right when that
 *  leaves the pie larger. In a `wide` region a legend taller than the region takes more columns on the right (#964). */
function regionFrame(spec: DiagramSpec, contentTop: number, fit: { w: number; h: number }, texts: string[], wide: boolean) {
  const n = Math.max(1, texts.length);
  const colW = SWATCH_W + 0.05 + Math.max(0, ...texts.map((t) => (estTextWidth(t, TEXT_PT) / 72) * 1.05));
  const colsIn = (w: number) => (n > 1 && 2 * colW + LEGEND_GAP <= w ? 2 : 1);
  const below = (w: number) => ({ w: 0, h: LEGEND_GAP / 2 + Math.ceil(n / colsIn(w)) * LEGEND_ROW });
  const pie = 2 * (Math.max(LOW_MIN_R, Math.min(MIN_R, Math.min(fit.w, fit.h) / 2 - RIM - FIT_PAD)) + RIM);
  const besideW = (cols: number) => cols * (LEGEND_GAP + colW);
  const besideH = (cols: number) => Math.ceil(n / cols) * LEGEND_ROW;
  let besideCols = 1;
  while (wide && besideCols < n && besideH(besideCols) > fit.h - 2 * FIT_PAD && pie + besideW(besideCols + 1) <= fit.w - 2 * FIT_PAD) besideCols++;
  const right = { w: besideW(besideCols), h: 0 };
  const rightH = besideH(besideCols);
  const full = computePieLayout(spec, contentTop).bbox;
  const sizes = [
    chartLayoutSize(fit, { w: Math.max(pie, colW), h: pie + below(fit.w).h }, full),
    chartLayoutSize(fit, { w: pie + right.w, h: Math.max(pie, rightH) }, full),
  ];
  const { w, h } = sizes[1].w < sizes[0].w ? sizes[1] : sizes[0];
  const radius = (l: { w: number; h: number }) => Math.min((w - l.w) / 2 - RIM, (h - l.h) / 2 - RIM, 2.4);
  const beside = rightH <= h && radius(right) > radius(below(w));
  const r = Math.max(0.3, radius(beside ? right : below(w)));
  const cols = beside ? besideCols : colsIn(w);
  const textW = Math.min(colW, beside ? (w - 2 * (r + RIM)) / cols - LEGEND_GAP : w);
  const blockW = cols * textW + (cols - 1) * LEGEND_GAP;
  const cx = beside ? (w - blockW - LEGEND_GAP) / 2 : w / 2; // pie + legend centred as one block
  const cy = contentTop + (beside ? Math.max(r + RIM, rightH / 2) : r + RIM);
  const legendX = beside ? cx + r + RIM + LEGEND_GAP : (w - blockW) / 2;
  const legendY = beside ? cy - rightH / 2 : cy + r + RIM + LEGEND_GAP / 2;
  const maxY = beside ? 2 * cy - contentTop : cy + r + RIM + below(w).h;
  return {
    cx, cy, r, legendX, legendY, legendStep: LEGEND_ROW, legendBelow: !beside,
    legend: texts.map((_, i) => ({ x: legendX + (i % cols) * (textW + LEGEND_GAP), y: legendY + Math.floor(i / cols) * LEGEND_ROW, w: textW })),
    bbox: { minX: 0, minY: contentTop, maxX: w, maxY },
  };
}

/** Where PowerPoint's own middle of a slice is, and the furthest a number goes, as shares of the radius. */
export const AT_MIDDLE = 0.5;
const AT_RIM = 0.8;
/** How far out a slice's number (and its `amount`, written over it) stands when it would reach both edges of the slice in
 *  the middle: as near the rim as it stays inside the circle. Undefined = it stays in the middle. */
export function nearRim(lay: Pick<PieLayout, "r" | "valuePt" | "hole">, s: { pct: number; midDeg: number }, amount = ""): number | undefined {
  if (lay.hole || s.pct >= 25) return undefined;
  const h = (lay.valuePt * (amount ? 2.2 : 1)) / 72;
  const w = (Math.max(`${Math.round(s.pct)}`.length * 0.6 + 1, amount.length * 0.55) * lay.valuePt) / 72; // a bold % is about 1em wide
  const inner = lay.r * AT_MIDDLE - h / 2; // the lower edge of the text, where the slice is narrower
  if (2 * inner * Math.tan((s.pct * Math.PI) / 100) >= w * 1.3) return undefined;
  const [dx, dy] = [Math.abs(Math.cos((s.midDeg * Math.PI) / 180)), Math.abs(Math.sin((s.midDeg * Math.PI) / 180))];
  const inside = (at: number) => Math.hypot(at * lay.r * dx + w / 2, at * lay.r * dy + h / 2) <= lay.r * 0.97;
  let at = AT_RIM;
  while (at > AT_MIDDLE && !inside(at)) at -= 0.02;
  return at;
}

/** The circle of a pie fitted into `region`, on the slide (inches). */
export function pieCircle(spec: DiagramSpec, contentTop: number, region: { x: number; y: number; w: number; h: number }): { cx: number; cy: number; r: number } {
  const lay = computePieLayout(spec, contentTop, region);
  const t = fitTransform(lay.bbox, region);
  return { cx: lay.cx * t.scale + t.offsetX, cy: lay.cy * t.scale + t.offsetY, r: lay.r * t.scale };
}

/** The colours of the slices: the given ones, then the palette's (chart-own-colors). */
export const sliceColors = (spec: DiagramSpec, labels: readonly string[], palette: readonly string[], accents?: Accents): readonly string[] =>
  partColors(palette, labels, labels.map((l) => !isSliceDim(spec, l)), spec.pie?.colors, accents);

/** @param region the region the pie will be fitted into (inches). The pie gets its own arrangement there (#957,
 *    #964); without a region, and in a wide one that holds it as well, the full-slide layout.
 *  @param colors slice colours, cycled (the template's, #960). */
export function computePieLayout(spec: DiagramSpec, contentTop: number, region?: { w: number; h: number }, colors: readonly string[] = PIE_COLORS, accents?: Accents): PieLayout {
  const raw = spec.nodes.filter((n) => (n.value ?? 0) > 0).map((n) => ({ label: n.label, value: n.value! }));
  const palette = sliceColors(spec, raw.map((s) => s.label), colors, accents);
  const total = raw.reduce((s, x) => s + x.value, 0) || 1;
  const availH = SLIDE_H - contentTop - 0.4;
  const r = Math.max(1.2, Math.min(availH / 2 - 0.1, 2.4));
  const cy = contentTop + availH / 2;
  const cx = 0.6 + r; // pie on the left, legend to its right

  let acc = 0;
  const startBase = 270; // start at 12 o'clock (0 = East, increasing clockwise)
  const slices = raw.map((s, i) => {
    const frac = s.value / total;
    const a0 = startBase + acc * 360;
    const a1 = startBase + (acc + frac) * 360;
    acc += frac;
    return {
      startDeg: a0, endDeg: a1, midDeg: (a0 + a1) / 2,
      color: palette[i % palette.length],
      ...(isSliceDim(spec, s.label) ? { dim: true } : {}),
      label: s.label, value: s.value, pct: frac * 100,
    };
  });

  const bbox = { minX: cx - r - 0.1, minY: cy - r - 0.1, maxX: SLIDE_W - 0.4, maxY: cy + r + 0.1 };
  if (region) {
    const texts = legendTexts(slices);
    const drawnAt = (l: { bbox: typeof bbox }) => fitTransform(l.bbox, { x: 0, y: 0, ...region }).scale;
    const wide = region.w >= WIDE_REGION * region.h;
    // the largest text wins: a legend that breaks into fewer columns in the smaller layout can cost more than it gains
    let best: ReturnType<typeof regionFrame> | undefined;
    for (let scale = TEXT_SCALE; scale > 0.99; scale -= TEXT_SCALE / 32) {
      const frame = regionFrame(spec, contentTop, textRoom(region, scale), texts, wide);
      if (!best || drawnAt(frame) > drawnAt(best) * 1.01) best = frame;
    }
    if (best && !(wide && drawnAt({ bbox }) >= drawnAt(best))) return { slices, ...best, valuePt: valuePt(drawnAt(best)), ...holeOf(spec, best.r) };
  }

  const legendStep = Math.min(0.42, Math.max(0.3, (2 * r) / Math.max(slices.length, 1)));
  const legendX = cx + r + 0.5;
  const legendY = cy - (slices.length * legendStep) / 2;
  return {
    cx, cy, r, slices, legendX, legendY, legendStep, legendBelow: false,
    legend: slices.map((_, i) => ({ x: legendX, y: legendY + i * legendStep, w: SWATCH_W + SLIDE_W - legendX - 0.5 })),
    bbox,
    valuePt: region ? valuePt(fitTransform(bbox, { x: 0, y: 0, ...region }).scale) : TEXT_PT,
    ...holeOf(spec, r),
  };
}

/** A slice's number is bold on a colour: drawn at 11pt at least, also in a pie whose other text ends at 10pt. */
const VALUE_MIN_PT = 11;
const valuePt = (scale: number) => Math.max(TEXT_PT, VALUE_MIN_PT / scale);

const holeOf = (spec: DiagramSpec, r: number) => (isDoughnut(spec) ? { hole: { r: r * holeShare(spec, r), lines: centerText(spec, r) } } : {});

/** One slice of a ring, clockwise from `a0` to `a1` (degrees), as cubic arcs of at most 90°. */
export function ringSegs(cx: number, cy: number, r: number, inner: number, a0: number, a1: number): PathSeg[] {
  const n = Math.max(1, Math.ceil((a1 - a0) / 90 - 1e-9));
  const at = (radius: number, deg: number) => ({ x: cx + radius * Math.cos((deg * Math.PI) / 180), y: cy + radius * Math.sin((deg * Math.PI) / 180) });
  const arc = (radius: number, from: number, to: number): PathSeg[] => Array.from({ length: n }, (_, i) => {
    const [d0, d1] = [from + ((to - from) * i) / n, from + ((to - from) * (i + 1)) / n];
    const k = (4 / 3) * Math.tan(((d1 - d0) * Math.PI) / 720) * radius;
    const [p, q] = [at(radius, d0), at(radius, d1)];
    const [t0, t1] = [(d0 * Math.PI) / 180, (d1 * Math.PI) / 180];
    return { op: "C", x1: p.x - k * Math.sin(t0), y1: p.y + k * Math.cos(t0), x2: q.x + k * Math.sin(t1), y2: q.y - k * Math.cos(t1), x: q.x, y: q.y };
  });
  return [{ op: "M", ...at(r, a0) }, ...arc(r, a0, a1), { op: "L", ...at(inner, a1) }, ...arc(inner, a1, a0), { op: "Z" }];
}

export function paintPie(dt: DrawTarget, lay: PieLayout, theme: ThemeConfig): void {
  const fonts = theme.fonts;
  const sep = theme.diagram_style.slide_bg ?? "#0A0E27"; // thin separator between slices
  const ink = bareTextColor(theme); // bare text on the slide bg (contrast-derived)
  const { cx, cy, r } = lay;
  const fade = dimSet(lay.slices.flatMap((s) => (s.dim ? [s.color] : [])), theme);
  const paint = (s: { color: string; dim?: boolean }) => (s.dim ? fade(s.color) : s.color);
  const labelR = lay.hole ? (r + lay.hole.r) / 2 : r * 0.62;
  const minPct = Math.max(4, 6.6 / r); // wide enough whatever the slice's direction; a thinner one is measured
  /** Whether a slice is as wide as its number, across its own direction, `at` this far from the centre. */
  const holds = (s: PieLayout["slices"][number], at: number) => {
    const [w, h] = [((`${Math.round(s.pct)}`.length * 0.6 + 1) * lay.valuePt) / 72, (lay.valuePt * 0.9) / 72];
    const across = Math.abs(Math.sin((s.midDeg * Math.PI) / 180)) * w + Math.abs(Math.cos((s.midDeg * Math.PI) / 180)) * h;
    return 2 * at * Math.tan((s.pct * Math.PI) / 100) >= across * 1.05;
  };

  // slices: each wedge + its % label, grouped
  for (const s of lay.slices) {
    dt.beginGroup();
    if (lay.hole) {
      // a full circle as one outline would close on itself: two halves, without the separator
      const whole = s.pct > 99.99;
      const cuts = whole ? [s.startDeg, s.midDeg, s.endDeg] : [s.startDeg, s.endDeg];
      cuts.slice(1).forEach((end, i) => dt.path?.(ringSegs(cx, cy, r, lay.hole!.r, cuts[i], end), { fill: paint(s), line: { color: whole ? paint(s) : sep, width: whole ? 0.5 : 1.25 } }));
    } else dt.wedge(cx, cy, r, s.startDeg, s.endDeg, { fill: paint(s), line: { color: sep, width: 1.25 } });
    const at = r * (nearRim(lay, s) ?? labelR / r);
    if (s.pct >= minPct || holds(s, at)) {
      const rad = (s.midDeg * Math.PI) / 180;
      const lx = cx + at * Math.cos(rad);
      const ly = cy + at * Math.sin(rad);
      dt.text(
        [{ text: `${Math.round(s.pct)}%`, fontSize: lay.valuePt, fontFace: fonts.body, color: pieLabelInk(paint(s), theme), bold: true }],
        { x: lx - 0.4, y: ly - 0.14, w: 0.8, h: 0.28 },
        { align: "center", valign: "middle", shrink: true },
      );
    }
    dt.endGroup();
  }

  if (lay.hole?.lines.length) {
    const { r: hr, lines } = lay.hole;
    dt.text(lines.map((l, i) => ({ text: l.text, fontSize: l.pt, fontFace: i === 0 ? fonts.heading : fonts.body, color: ink, bold: i === 0 })),
      { x: cx - hr, y: cy - hr, w: 2 * hr, h: 2 * hr }, { align: "center", valign: "middle", tight: true });
  }

  const texts = legendTexts(lay.slices);
  // legend: colour swatch + "label  value", one row per slice
  lay.slices.forEach((s, i) => {
    const { x, y, w } = lay.legend[i];
    dt.beginGroup();
    dt.shape("rect", { x, y: y + lay.legendStep / 2 - 0.09, w: 0.18, h: 0.18 }, { fill: paint(s), line: { color: paint(s), width: 0 } });
    dt.text(
      [{ text: texts[i], fontSize: TEXT_PT, fontFace: fonts.body, color: ink, bold: false }],
      { x: x + SWATCH_W, y, w: w - SWATCH_W, h: lay.legendStep },
      { align: "left", valign: "middle", shrink: true },
    );
    dt.endGroup();
  });
}
