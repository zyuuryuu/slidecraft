/**
 * A pie's heading stands over its circle, not over the middle of circle and legend, and a narrow slice's number stands
 * where the slice is wide enough for it; in the shapes and in the native chart alike.
 */
import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { generatePptx } from "../src/engine/placeholder-filler";
import { loadTemplate } from "../src/engine/template-loader";
import { templateBytes } from "./native-chart-fixtures";
import { parseMd } from "../src/engine/md-parser";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { computePieLayout, nearRim, pieCircle } from "../src/engine/diagram-pie";
import { chartSpecToNativeChart, nativeChartRect } from "../src/engine/pptx-native-chart";
import { withTitleRoom } from "../src/engine/figure-title";
import { midnightExecutive } from "../src/engine/theme";
import { slideFigures } from "../src/engine/slide-figures";
import { renderDiagramToSvg } from "../src/engine/svg-writer";
import { estTextWidth } from "../src/engine/draw-target";

const pie = (title: string) => `pie title ${title}\n  "ピッキング" : 56\n  "返品対応" : 24\n  "残業" : 14\n  "その他" : 6`;
const deckOf = (...titles: string[]) => parseMd(`# 円\n\n${titles.map((t) => "```mermaid\n" + pie(t) + "\n```").join("\n\n")}\n`);
type Region = Parameters<typeof withTitleRoom>[1][number];
const placed = (titles: string[], boxes: { x: number; y: number; w: number; h: number }[]) => {
  const slide = deckOf(...titles).slides[0];
  const figures = slideFigures(slide);
  return withTitleRoom(slide, boxes.map((style, i) => ({ figure: figures[i], ph: { style } }) as unknown as Region));
};
const middle = (b: { x: number; w: number }) => b.x + b.w / 2;
const SPEC = mermaidToDiagramSpec(pie("内訳"))!;

describe("a pie's heading", () => {
  const [r] = placed(["削減額の内訳（%）"], [{ x: 6.6, y: 1.5, w: 5.9, h: 4.7 }]);
  const box = r.title!.box;
  const circle = pieCircle(SPEC, 0.8, r.ph.style);

  it("is centred on the circle and stands right above it", () => {
    expect(middle(box)).toBeCloseTo(circle.cx, 3);
    expect(Math.abs(circle.cx - middle(r.ph.style))).toBeGreaterThan(0.3); // the legend moves the circle off the middle
    const gap = circle.cy - circle.r - (box.y + box.h);
    expect(gap).toBeGreaterThan(0.1);
    expect(gap).toBeLessThan(0.25);
  });

  it("stays inside the region and keeps the width its text needs", () => {
    const [long] = placed(["物流センターの年間の削減額とその内訳を費目ごとに見た割合"], [{ x: 6.6, y: 1.5, w: 5.9, h: 4.7 }]);
    const { lines, pt, box: b } = long.title!;
    expect(b.x).toBeGreaterThanOrEqual(6.6 - 1e-6);
    expect(b.x + b.w).toBeLessThanOrEqual(12.5 + 1e-6);
    expect(b.w).toBeGreaterThanOrEqual(Math.max(...lines.map((l) => estTextWidth(l, pt))) / 72);
  });

  it("stays level with the one beside it", () => {
    const two = placed(["2024年度", "2025年度"], [{ x: 0.8, y: 1.5, w: 5.6, h: 4.7 }, { x: 6.9, y: 1.5, w: 5.6, h: 4.7 }]);
    expect(two[0].title!.box.y).toBe(two[1].title!.box.y);
  });
});

it("amounts from 1,000 are written in groups of three digits in the legend, all alike", () => {
  const legend = (a: number, b: number) => renderDiagramToSvg(mermaidToDiagramSpec(`pie\n  "国内" : ${a}\n  "海外" : ${b}`)!, {});
  expect(legend(5600, 600)).toMatch(/5,600[\s\S]*600/);
  expect(legend(1234.5, 600)).toMatch(/1,234\.5[\s\S]*600\.0/);
  expect(legend(56, 4.5)).toMatch(/56[\s\S]*4\.5/);
});

describe("the place of the circle and of the numbers in the native chart", () => {
  const region = { x: 6.6, y: 1.9, w: 5.9, h: 4.3 };
  const nc = chartSpecToNativeChart(SPEC, midnightExecutive(), region)!;
  const frame = nativeChartRect(SPEC, region)!;
  const circle = pieCircle(SPEC, 0.8, region);

  it("draws the circle where the shapes have it", () => {
    const l = nc.options.layout as { x: number; y: number; w: number; h: number };
    expect(frame.x + (l.x + l.w / 2) * frame.w).toBeCloseTo(circle.cx, 3);
    expect(frame.y + (l.y + l.h / 2) * frame.h).toBeCloseTo(circle.cy, 3);
    expect((l.w * frame.w) / 2).toBeCloseTo(circle.r, 3);
  });

  it("moves only the 6% to the rim, along its own slice", () => {
    const lay = computePieLayout(SPEC, 0.8, region);
    expect(lay.slices.map((s) => nearRim(lay, s) !== undefined)).toEqual([false, false, false, true]);
    const out = nearRim(lay, lay.slices[3])! - 0.5;
    expect(out).toBeGreaterThan(0.2);
    const moves = nc.pointLabelMoves!;
    expect(moves.slice(0, 3)).toEqual([undefined, undefined, undefined]);
    const a = (lay.slices[3].midDeg * Math.PI) / 180;
    expect(moves[3]!.x * frame.w).toBeCloseTo(out * circle.r * Math.cos(a), 3);
    expect(moves[3]!.y * frame.h).toBeCloseTo(out * circle.r * Math.sin(a), 3);
  });

  it("moves a slice further out when its amount stands over the share", () => {
    const lay = { r: 1.1, valuePt: 11 };
    const at = (pct: number, amount?: string) => nearRim(lay, { pct, midDeg: 213 }, amount);
    expect([at(18), at(56, "5,600")]).toEqual([undefined, undefined]);
    const out = at(18, "1,800")!;
    expect(out).toBeGreaterThan(0.5);
    // the far corner of the text stays inside the circle
    const [a, w, h] = [(213 * Math.PI) / 180, (estTextWidth("1,800", 11) / 72), (2.2 * 11) / 72];
    expect(Math.hypot(out * lay.r * Math.abs(Math.cos(a)) + w / 2, out * lay.r * Math.abs(Math.sin(a)) + h / 2)).toBeLessThan(lay.r);
  });

  it("writes the move into that slice's label", async () => {
    const zip = await JSZip.loadAsync(await generatePptx(deckOf("2024年度", "2025年度"), await loadTemplate(templateBytes()), undefined, { charts: "native" }));
    const xml = await zip.file("ppt/charts/chart1.xml")!.async("string");
    const labels = xml.match(/<c:dLbl>[\s\S]*?<\/c:dLbl>/g)!;
    expect(labels.map((l) => /<c:idx val="\d"\/><c:layout><c:manualLayout>/.test(l))).toEqual([false, false, false, true]);
  });
});
