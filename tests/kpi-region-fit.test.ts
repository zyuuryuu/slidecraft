/**
 * 本文の横（region）に置いた KPI 図：全幅（スライド幅）前提で並べたカードを列の幅に縮めると、値の文字が
 * 縮みすぎる（全幅 12.3in → 列 5.6in で約 0.45 倍、30pt の値が 14pt 相当）。sequence と同じく region の
 * 大きさ（layoutFit）を配置に渡し、カードを列の中でほぼ原寸に並べる。全幅のとき（fit なし）は従来どおり。
 */
import { describe, it, expect } from "vitest";
import { computeKpiLayout } from "../src/engine/diagram-kpi";
import { fitTransform, estTextWidth } from "../src/engine/draw-target";
import { DEFAULT_THEME } from "../src/engine/theme";
import { DiagramSpecSchema } from "../src/engine/schema";

const spec = (n: number) => DiagramSpecSchema.parse({
  type: "kpi", nodes: [], edges: [],
  kpi: { cards: Array.from({ length: n }, (_, i) => ({ value: `${i + 1},200億`, label: `指標${i + 1}`, delta: "+12%", trend: "up" })) },
});
const REGION = { x: 6.9, y: 1.7, w: 5.85, h: 5.0 };

describe("KPI cards fitted to a region", () => {
  it("full slide (no fit): unchanged layout — 3 cards in one row across the slide", () => {
    const kl = computeKpiLayout(spec(3), 0.8, DEFAULT_THEME);
    expect(kl.cards).toHaveLength(3);
    expect(new Set(kl.cards.map((c) => c.y)).size).toBe(1);
    expect(kl.bbox.maxX - kl.bbox.minX).toBeGreaterThan(12);
  });

  it.each([2, 3, 4, 6])("%i cards in a text+figure column are drawn near full size (scale ≥ 0.9)", (n) => {
    const kl = computeKpiLayout(spec(n), 0.8, DEFAULT_THEME, { w: REGION.w, h: REGION.h });
    expect(kl.cards).toHaveLength(n);
    expect(fitTransform(kl.bbox, REGION).scale).toBeGreaterThanOrEqual(0.9);
    for (const c of kl.cards) expect(c.w).toBeGreaterThanOrEqual(1.6);
  });

  it("no short last row when an even grid fits: 3 cards that fit 2 per row are stacked in 1 column", () => {
    const kl = computeKpiLayout(spec(3), 0.8, DEFAULT_THEME, { w: REGION.w, h: REGION.h });
    expect(new Set(kl.cards.map((c) => c.x)).size).toBe(1);
    const k4 = computeKpiLayout(spec(4), 0.8, DEFAULT_THEME, { w: REGION.w, h: REGION.h });
    expect(new Set(k4.cards.map((c) => c.x)).size).toBe(2); // 2 × 2
  });

  it("columns are chosen so the widest value stays on one line (no '8,400 / 億' wrap)", () => {
    const s = spec(3);
    const kl = computeKpiLayout(s, 0.8, DEFAULT_THEME, { w: REGION.w, h: REGION.h });
    const need = Math.max(...s.kpi!.cards.map((c) => estTextWidth(c.value, 30) / 72)) + 0.4; // value box 0.2in + insets 0.2in
    for (const c of kl.cards) expect(c.w).toBeGreaterThanOrEqual(need);
  });
});
