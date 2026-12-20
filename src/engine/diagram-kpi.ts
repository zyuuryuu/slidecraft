/**
 * diagram-kpi.ts — KPI "big number" cards layout + painter (a "second engine").
 *
 * A row/grid of stat tiles, each a filled panel with a large value, a caption and
 * an optional delta (tinted by trend up/down). Common in report/dashboard slides.
 * Native shapes (rounded rects + text), not an image. Authored as a DiagramSpec
 * (type "kpi"); no Mermaid equivalent.
 *
 * Pure logic (R2): no DOM / Tauri.
 */

import type { DiagramSpec } from "./schema";
import type { ThemeConfig } from "./theme";
import { estTextWidth, type DrawTarget } from "./draw-target";
import { SLIDE_W, SLIDE_H } from "./layout-engine";

export interface KpiCardBox {
  x: number; y: number; w: number; h: number;
  value: string; label: string; delta: string; deltaColor: string;
}
export interface KpiLayout {
  cards: KpiCardBox[];
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

function deltaColor(trend: string, theme: ThemeConfig): string {
  const t = trend.toLowerCase();
  if (t === "up" || t === "+" || t === "good") return "#10B981";
  if (t === "down" || t === "-" || t === "bad") return "#EF4444";
  return theme.palette.accent;
}

/** Narrowest card (inches), and the value font the painter draws (pt). */
const MIN_CARD_W = 1.6;
const VALUE_PT = 30;
/** Card width the widest value needs on one line: its estimated width + the value box's 0.2in + text insets. */
const valueCardW = (cards: { value: string }[]) =>
  Math.max(MIN_CARD_W, ...cards.map((c) => estTextWidth(c.value, VALUE_PT) / 72 + 0.45));
/** fitTransform's padding (draw-target.ts): the grid is laid out this much narrower so the fit lands at ~1:1. */
const FIT_PAD = 0.12;

/** Columns for a region grid: the widest that fits (maxCols), unless it leaves a short last row and fewer columns
 *  that divide the cards evenly still fit the height with roomy cards (3 cards in 2 columns → 1 column). Below
 *  STACK_MIN_H the value, delta and caption crowd each other, so a short last row is the better choice then. */
const STACK_MIN_H = 1.3;
function fitColumns(n: number, maxCols: number, availH: number, gap: number): number {
  if (n % maxCols === 0) return maxCols;
  for (let c = maxCols - 1; c >= 1; c--) {
    const rows = n / c;
    if (n % c === 0 && rows * STACK_MIN_H + (rows - 1) * gap <= availH) return c;
  }
  return maxCols;
}

/**
 * @param fit the region the cards will be fitted into (diagram beside text). Given → the cards are laid out in
 *   that width (as many columns as keep the widest value on one line), so the fit draws them near full size instead of
 *   shrinking a full-slide row. Omitted → the full-slide layout, unchanged.
 */
export function computeKpiLayout(spec: DiagramSpec, contentTop: number, theme: ThemeConfig, fit?: { w: number; h: number }): KpiLayout {
  const cards = spec.kpi?.cards ?? [];
  const n = Math.max(1, cards.length);
  const gap = 0.3;
  const margin = fit ? 0 : 0.5;
  const totalW = fit ? Math.max(MIN_CARD_W, fit.w - 2 * FIT_PAD - 0.1) : SLIDE_W - 2 * margin;
  const avail = fit ? fit.h - 2 * FIT_PAD - 0.1 : SLIDE_H - contentTop - 0.4;
  const cols = fit ? fitColumns(n, Math.max(1, Math.min(n, 4, Math.floor((totalW + gap) / (valueCardW(cards) + gap)))), avail, gap) : Math.min(n, 4);
  const rows = Math.ceil(n / cols);
  const cardW = (totalW - gap * (cols - 1)) / cols;
  const cardH = Math.max(1.1, Math.min(2.0, (avail - gap * (rows - 1)) / rows));
  const gridH = rows * cardH + (rows - 1) * gap;
  const top = fit ? contentTop : contentTop + Math.max(0, (avail - gridH) / 2);

  const boxes: KpiCardBox[] = cards.map((c, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    return {
      x: margin + col * (cardW + gap),
      y: top + row * (cardH + gap),
      w: cardW, h: cardH,
      value: c.value, label: c.label, delta: c.delta, deltaColor: deltaColor(c.trend, theme),
    };
  });

  return {
    cards: boxes,
    bbox: { minX: margin - 0.05, minY: top - 0.05, maxX: margin + totalW + 0.05, maxY: top + gridH + 0.05 },
  };
}

export function paintKpi(dt: DrawTarget, lay: KpiLayout, theme: ThemeConfig): void {
  const fonts = theme.fonts;
  const navy = theme.palette.navy;
  const accent = theme.palette.accent;

  for (const c of lay.cards) {
    dt.beginGroup();
    // panel + a thin accent bar along the top edge
    dt.shape("rounded_rect", { x: c.x, y: c.y, w: c.w, h: c.h }, { fill: navy, line: { color: navy, width: 0 }, rectRadius: 0.1 });
    dt.shape("rect", { x: c.x, y: c.y, w: c.w, h: 0.08 }, { fill: accent, line: { color: accent, width: 0 } });

    // big value
    dt.text([{ text: c.value, fontSize: VALUE_PT, fontFace: fonts.heading, color: "#FFFFFF", bold: true }],
      { x: c.x + 0.1, y: c.y + c.h * 0.14, w: c.w - 0.2, h: c.h * 0.42 }, { align: "center", valign: "middle", shrink: true });
    // delta (trend-tinted)
    if (c.delta) {
      dt.text([{ text: c.delta, fontSize: 13, fontFace: fonts.body, color: c.deltaColor, bold: true }],
        { x: c.x + 0.1, y: c.y + c.h * 0.55, w: c.w - 0.2, h: c.h * 0.2 }, { align: "center", valign: "middle", shrink: true });
    }
    // caption
    dt.text([{ text: c.label, fontSize: 11, fontFace: fonts.body, color: "#CBD5E1", bold: false }],
      { x: c.x + 0.1, y: c.y + c.h * (c.delta ? 0.74 : 0.6), w: c.w - 0.2, h: c.h * 0.22 }, { align: "center", valign: "middle", shrink: true });
    dt.endGroup();
  }
}
