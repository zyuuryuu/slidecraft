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
import { BUILTIN_SERIES } from "./series-colors";
import { contrastRatio } from "./layout-block-paint";
import { SLIDE_W, SLIDE_H } from "./layout-engine";

// Distinct, dark-theme-friendly slice colours (cycled), used when there is no template to take them from.
export const PIE_COLORS = BUILTIN_SERIES;

/** #923: ink for the text ON a slice — white or the theme's dark ink, whichever contrasts more with that slice.
 *  Shared by the painter (PPTX shapes + preview) and the native chart's data labels. */
export function pieLabelInk(sliceColor: string, theme: ThemeConfig): string {
  const dark = `#${theme.palette.dark_text.replace(/^#/, "")}`;
  return contrastRatio(dark, sliceColor) > contrastRatio("#FFFFFF", sliceColor) ? dark : "#FFFFFF";
}

export interface PieLayout {
  cx: number;
  cy: number;
  r: number;
  slices: { startDeg: number; endDeg: number; midDeg: number; color: string; label: string; value: number; pct: number }[];
  legendX: number;
  legendY: number;
  legendStep: number;
  /** One legend row's box per slice (swatch + text), in slice order. */
  legend: { x: number; y: number; w: number }[];
  /** #957: the legend sits under the pie (a narrow region), not to its right. */
  legendBelow: boolean;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

/** #957: a region at least this wide for its height keeps the full-slide arrangement (pie left, legend right) while
 *  that is still readable there (#964). Every bundled two-box layout is narrower (up to 1.61) and every full-width
 *  body, solo pies included, wider. */
const WIDE_REGION = 1.7;
const TEXT_PT = 10;
const READABLE_PT = 9; // #964: a wide region where the full-slide arrangement would draw smaller text gets its own
const SWATCH_W = 0.28; // swatch + the gap before its text
const LEGEND_ROW = 0.3;
const LEGEND_GAP = 0.3; // pie → legend, and between legend columns
const RIM = 0.1; // room around the circle
const MIN_R = 0.9; // the smallest pie worth drawing before the whole figure is shrunk instead

const legendText = (s: { label: string; value: number }) => `${s.label}  ${s.value}`;

/** #957: the pie and its legend arranged for a region of size `fit`, so the fit keeps the text near full size (as
 *  KPI #893, xychart / radar #918). The legend goes under the pie in one or two columns, or to its right when that
 *  leaves the pie larger. In a `wide` region a legend taller than the region takes more columns on the right (#964). */
function regionFrame(spec: DiagramSpec, contentTop: number, fit: { w: number; h: number }, texts: string[], wide: boolean) {
  const n = Math.max(1, texts.length);
  const colW = SWATCH_W + 0.05 + Math.max(0, ...texts.map((t) => (estTextWidth(t, TEXT_PT) / 72) * 1.05));
  const colsIn = (w: number) => (n > 1 && 2 * colW + LEGEND_GAP <= w ? 2 : 1);
  const below = (w: number) => ({ w: 0, h: LEGEND_GAP / 2 + Math.ceil(n / colsIn(w)) * LEGEND_ROW });
  const pie = 2 * (MIN_R + RIM);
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

/** @param fit the region the pie will be fitted into (inches). A region that is not wide (WIDE_REGION), or too low for
 *    readable text, gets its own arrangement (#957, #964); any other, and none, the full-slide layout, unchanged.
 *  @param colors slice colours, cycled (the template's, #960). */
export function computePieLayout(spec: DiagramSpec, contentTop: number, fit?: { w: number; h: number }, colors: readonly string[] = PIE_COLORS): PieLayout {
  const raw = spec.nodes.filter((n) => (n.value ?? 0) > 0).map((n) => ({ label: n.label, value: n.value! }));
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
      color: colors[i % colors.length],
      label: s.label, value: s.value, pct: frac * 100,
    };
  });

  const bbox = { minX: cx - r - 0.1, minY: cy - r - 0.1, maxX: SLIDE_W - 0.4, maxY: cy + r + 0.1 };
  if (fit) {
    const wide = fit.w >= WIDE_REGION * fit.h;
    const readable = TEXT_PT * fitTransform(bbox, { x: 0, y: 0, ...fit }).scale >= READABLE_PT;
    if (!wide || !readable) return { slices, ...regionFrame(spec, contentTop, fit, slices.map(legendText), wide) };
  }

  const legendStep = Math.min(0.42, Math.max(0.3, (2 * r) / Math.max(slices.length, 1)));
  const legendX = cx + r + 0.5;
  const legendY = cy - (slices.length * legendStep) / 2;
  return {
    cx, cy, r, slices, legendX, legendY, legendStep, legendBelow: false,
    legend: slices.map((_, i) => ({ x: legendX, y: legendY + i * legendStep, w: SWATCH_W + SLIDE_W - legendX - 0.5 })),
    bbox,
  };
}

export function paintPie(dt: DrawTarget, lay: PieLayout, theme: ThemeConfig): void {
  const fonts = theme.fonts;
  const sep = theme.diagram_style.slide_bg ?? "#0A0E27"; // thin separator between slices
  const ink = bareTextColor(theme); // bare text on the slide bg (contrast-derived)
  const { cx, cy, r } = lay;
  const minPct = Math.max(4, 6.6 / r); // a slice too thin for its label at this radius gets none (4% on a full-size pie)

  // slices: each wedge + its % label, grouped
  for (const s of lay.slices) {
    dt.beginGroup();
    dt.wedge(cx, cy, r, s.startDeg, s.endDeg, { fill: s.color, line: { color: sep, width: 1.25 } });
    if (s.pct >= minPct) {
      const rad = (s.midDeg * Math.PI) / 180;
      const lx = cx + r * 0.62 * Math.cos(rad);
      const ly = cy + r * 0.62 * Math.sin(rad);
      dt.text(
        [{ text: `${Math.round(s.pct)}%`, fontSize: TEXT_PT, fontFace: fonts.body, color: pieLabelInk(s.color, theme), bold: true }],
        { x: lx - 0.4, y: ly - 0.14, w: 0.8, h: 0.28 },
        { align: "center", valign: "middle", shrink: true },
      );
    }
    dt.endGroup();
  }

  // legend: colour swatch + "label  value", one row per slice
  lay.slices.forEach((s, i) => {
    const { x, y, w } = lay.legend[i];
    dt.beginGroup();
    dt.shape("rect", { x, y: y + lay.legendStep / 2 - 0.09, w: 0.18, h: 0.18 }, { fill: s.color, line: { color: s.color, width: 0 } });
    dt.text(
      [{ text: legendText(s), fontSize: TEXT_PT, fontFace: fonts.body, color: ink, bold: false }],
      { x: x + SWATCH_W, y, w: w - SWATCH_W, h: lay.legendStep },
      { align: "left", valign: "middle", shrink: true },
    );
    dt.endGroup();
  });
}
