/**
 * pptx-native-chart.ts — DiagramSpec（pie / xychart / radar）→ PptxGenJS `addChart` の入力（#554 段 1）。
 *
 * `charts: "native"` の書き出しで、グラフを図形の集まりでなく PowerPoint のネイティブ chart（埋め込み
 * ワークブック付き＝受け手が「データの編集」で数値や色を直せる）として出すための写像。既定の図形描画
 * （diagram-pie / diagram-xychart / diagram-radar の painter）は一切変えない。
 *
 * 同じ意味の二重計算（R8）を避けるため、データの取捨（pie は value > 0 のみ・系列名の既定・系列色）は
 * painter の layout と同じ規則・同じ配色定数を使い、tests/pptx-native-chart.test.ts の一致テストで
 * layout が描くデータと突き合わせる。プレビュー／HTML／get_slide_image は painter のまま＝近似。
 *
 * Pure logic (R2): no DOM / Tauri.
 */

import type { DiagramSpec } from "./schema";
import type { DeckIR } from "./slide-schema";
import { slideFigures } from "./slide-figures";
import { slideBlockDiagrams } from "./slide-diagrams";
import { parseDiagramYaml } from "./diagram-node-shrink";
import { mermaidToDiagramSpec } from "./mermaid-to-diagram";
import { type ThemeConfig, bareTextColor } from "./theme";
import { estTextWidth, fitTransform, type Box, type FigureBox } from "./draw-target";
import { AT_MIDDLE, HOLE, PIE_COLORS, computePieLayout, holeShare, isDoughnut, isSliceDim, sliceColors, nearRim, pieLabelInk, roomForBoth } from "./diagram-pie";
import { computeXychartLayout } from "./diagram-xychart";
import { SERIES_COLORS as RADAR_COLORS, RINGS as RADAR_RINGS, computeRadarLayout } from "./diagram-radar";
import { AXIS_PT, PIE_LEGEND_PT, baseOptions, hex, type NativeChart } from "./pptx-native-chart-base";
import { xyChart } from "./pptx-native-xychart";
import { scatterChart } from "./pptx-native-scatter";
import { computeScatterLayout } from "./diagram-scatter";
import { dimSet } from "./series-colors";
import { sliceTexts } from "./xychart-data";
import { accentsOn } from "./chart-own-colors";

export type { NativeChart } from "./pptx-native-chart-base";

/** 書き出しオプション: 既定 "shapes"＝現状の図形描画（byte-identical）／"native"＝ネイティブ chart。 */
export type ChartsMode = "shapes" | "native";

export const EMU_PER_INCH = 914400;

/** paintDiagram's start line for an embedded figure (omitTitle). */
export const EMBED_TOP = 0.8;

function pieChart(spec: DiagramSpec, theme: ThemeConfig, region?: Box): NativeChart | null {
  // painter と同じ規則（value > 0 のみ）で slice を取る — 同じ配色を index で巡回
  const slices = spec.nodes.filter((n) => (n.value ?? 0) > 0);
  if (slices.length === 0) return null;
  const palette = sliceColors(spec, slices.map((n) => n.label), theme.figure?.series ?? PIE_COLORS, accentsOn(theme));
  const plain = slices.map((_, i) => palette[i % palette.length]);
  const fade = dimSet(plain.filter((_, i) => isSliceDim(spec, slices[i].label)), theme);
  const colors = slices.map((n, i) => (isSliceDim(spec, n.label) ? fade(plain[i]) : plain[i]));
  const ring = isDoughnut(spec);
  const lay = computePieLayout(spec, EMBED_TOP, region);
  const total = slices.reduce((n, s) => n + s.value!, 0);
  // values that are shares already would say the same twice, and a small pie has no room for both
  const showValue = Math.abs(total - 100) > 0.01 && roomForBoth(spec, lay.r);
  const amounts = sliceTexts(slices.map((s) => s.value!));
  return {
    type: ring ? "doughnut" : "pie",
    ...(ring ? centred(spec, theme, region) : {}),
    data: [{ name: spec.title ?? "", labels: slices.map((n) => n.label), values: slices.map((n) => n.value!) }],
    pointLabelColors: colors.map((c) => hex(pieLabelInk(c, theme))),
    pointLabelMoves: lay.slices.map((s, i) => moveOut(nearRim(lay, s, showValue ? amounts[i] : ""), s.midDeg, circleBox(spec, region))),
    options: {
      // painter の pie は自前のタイトルを描かない（凡例＋% ラベル）— それに合わせる
      ...baseOptions(theme, undefined, lay.legendBelow ? "b" : "r", PIE_LEGEND_PT),
      chartColors: colors.map(hex),
      dataBorder: { pt: 1.25, color: hex(theme.diagram_style.slide_bg ?? "#0A0E27") },
      // the native legend shows category names only (the painter's legend reads "製品A  42"), so the value
      // rides on the slice label with the % instead (#566 (a)); the workbook's category names stay untouched
      showPercent: true,
      showValue,
      dataLabelColor: "FFFFFF", // replaced per slice by pointLabelColors
      dataLabelFontSize: lay.valuePt,
      dataLabelFontBold: true,
      dataLabelFontFace: theme.fonts.body,
      ...(ring ? { holeSize: Math.round(holeShare(spec, lay.r) * 100) } : { dataLabelPosition: "ctr" as const }), // a ring has no label positions
      layout: circleBox(spec, region),
      firstSliceAng: 0, // 12 時から時計回り（painter と同じ）
    },
  };
}

/** The circle's box in shares of the chart's frame: where the painter has it. Left to PowerPoint, the circle goes off the
 *  middle of its heading and its centre text, and a small ring gets too small for its numbers. */
function circleBox(spec: DiagramSpec, region?: Box): Box {
  const { cx, cy, r } = computePieLayout(spec, EMBED_TOP, region);
  const f = frameBounds(spec, region)!;
  const [w, h] = [f.maxX - f.minX, f.maxY - f.minY];
  return { x: (cx - r - f.minX) / w, y: (cy - r - f.minY) / h, w: (2 * r) / w, h: (2 * r) / h };
}
/** From the middle of a slice out to `at`, in shares of the chart's frame (`circle` = the circle's box in them). */
function moveOut(at: number | undefined, deg: number, circle: Box): { x: number; y: number } | undefined {
  if (at === undefined) return undefined;
  const [a, out] = [(deg * Math.PI) / 180, (at - AT_MIDDLE) / 2];
  return { x: out * circle.w * Math.cos(a), y: out * circle.h * Math.sin(a) };
}

function centred(spec: DiagramSpec, theme: ThemeConfig, region?: Box): Pick<NativeChart, "overlay"> {
  const box = circleBox(spec, region);
  const lines = computePieLayout(spec, EMBED_TOP, region).hole?.lines ?? [];
  if (lines.length === 0) return {};
  const inset = (1 - HOLE) / 2;
  return {
    overlay: {
      box: { x: box.x + box.w * inset, y: box.y + box.h * inset, w: box.w * HOLE, h: box.h * HOLE },
      lines, color: hex(bareTextColor(theme)), fonts: [theme.fonts.heading, theme.fonts.body],
    },
  };
}

function radarChart(spec: DiagramSpec, theme: ThemeConfig): NativeChart | null {
  const r = spec.radar;
  if (!r || r.series.length === 0 || r.axes.length === 0) return null;
  const max = r.max > 0 ? r.max : 5; // painter と同じ既定
  const ink = hex(bareTextColor(theme));
  const palette = theme.figure?.series ?? RADAR_COLORS;
  const values = r.series.map((s) => r.axes.map((_, k) => s.values[k] ?? 0));
  const top = Math.max(max, ...values.flat());
  // painter は max 超えを外周にクランプして描くが、ネイティブは実データを持つので、軸の上限を超えた値まで
  // 広げる（固定 max のままだと線が軸の外へはみ出して描かれる — LibreOffice 描画で実測）。
  return {
    type: "radar",
    // 値は丸めない（受け手が編集する実データ）。欠けた軸は 0（painter 同様）
    data: r.series.map((s, si) => ({ name: s.name || `系列 ${si + 1}`, labels: r.axes, values: values[si] })),
    options: {
      ...baseOptions(theme, spec.title, r.series.length > 1 ? "b" : null),
      radarStyle: "marker",
      chartColors: r.series.map((_, si) => hex(palette[si % palette.length])),
      lineSize: 2,
      lineDataSymbol: "circle",
      lineDataSymbolSize: 7,
      valAxisMinVal: 0,
      valAxisMaxVal: top,
      // the painter's RINGS rings, the outer one on the axis top (unset, renderers picked a unit of 5 and drew a
      // single ring — #566); no value labels on the rings, like the painter
      valAxisMajorUnit: top / RADAR_RINGS,
      valAxisLabelPos: "none",
      catAxisLabelColor: ink,
      catAxisLabelFontFace: theme.fonts.body,
      catAxisLabelFontSize: AXIS_PT,
      // both hidden, but the reader can turn them on: not PptxGenJS's own 12pt
      valAxisLabelFontSize: AXIS_PT,
      dataLabelFontSize: AXIS_PT,
      valGridLine: { color: hex(theme.diagram_style.edge_color), size: 0.5 },
    },
  };
}

/** 段 1 の対象（pie / xychart / radar）なら addChart の入力（region ＝図形版と同じ枠。円の凡例の位置が決まる）、対象外・データ無しは null（＝図形描画へフォールバック）。 */
export function chartSpecToNativeChart(spec: DiagramSpec, theme: ThemeConfig, region?: FigureBox): NativeChart | null {
  if (spec.type === "pie") return pieChart(spec, theme, region);
  if (spec.type === "xychart") return xyChart(spec, theme, EMBED_TOP, region);
  if (spec.type === "scatter") return scatterChart(spec, theme, region);
  if (spec.type === "radar") return radarChart(spec, theme);
  return null;
}

/** pie: what a native legend row needs right of the painter's legendX — swatch 0.18 + gap 0.28 (as the
 *  painter's legend) + the longest category name; plus a margin for the chart's own inner padding. */
const PIE_LEGEND_INSET = 0.46;
const PIE_FRAME_MARGIN = 0.3;

const NATIVE_TYPES: ReadonlySet<string> = new Set(["pie", "xychart", "scatter", "radar"]);

/** Whether the deck has a figure of a type that chartSpecToNativeChart can turn into a native chart. */
export function deckHasCharts(deck: DeckIR): boolean {
  const isChart = (spec: DiagramSpec | null | undefined) => !!spec && NATIVE_TYPES.has(spec.type);
  return deck.slides.some((slide) =>
    slideFigures(slide).some((f) => isChart(f.kind === "diagram" ? parseDiagramYaml(f.yaml) : f.kind === "mermaid" ? mermaidToDiagramSpec(f.mermaid) : null))
    || slideBlockDiagrams(slide).some((yaml) => isChart(parseDiagramYaml(yaml))));
}

/** 埋め込み図（omitTitle＝painter の contentTop 0.8）の配置矩形（inch）: layout の bbox を、region があれば
 *  painter と同じ fitTransform で region に収めたもの。図形版の図が占める矩形と同じ。対象外は null。
 *  pie だけは右端を「凡例の右端の見積もり」で切る（#566）: 図形版の bbox は凡例の文字のため SLIDE_W - 0.4 まで
 *  取るが、ネイティブ chart は枠いっぱいに広がり凡例を枠の右端に置くので、そのままでは円と凡例が離れる。
 *  縮尺・左上は図形版と同じ（円は図形版の円の位置に描かれる）。 */
export function nativeChartRect(spec: DiagramSpec, region?: FigureBox): (Box & { scale: number }) | null {
  const b = frameBounds(spec, region);
  if (!b) return null;
  const t = region ? fitTransform(b.full, region) : { scale: 1, offsetX: 0, offsetY: 0 };
  return {
    x: b.minX * t.scale + t.offsetX,
    y: b.minY * t.scale + t.offsetY,
    w: (b.maxX - b.minX) * t.scale,
    h: (b.maxY - b.minY) * t.scale,
    scale: t.scale,
  };
}

/** The frame before the fit: the layout's bounds (`full`), for a pie cut at the legend's right end. */
function frameBounds(spec: DiagramSpec, region?: FigureBox) {
  const contentTop = EMBED_TOP;
  const pie = spec.type === "pie" ? computePieLayout(spec, contentTop, region) : null;
  const bbox =
    pie ? pie.bbox
    : spec.type === "xychart" ? computeXychartLayout(spec, contentTop, region).bbox
    : spec.type === "scatter" ? computeScatterLayout(spec, contentTop, region).bbox
    : spec.type === "radar" ? computeRadarLayout(spec, contentTop, region).bbox
    : null;
  if (!bbox) return null;
  const beside = pie && !pie.legendBelow ? pie : null; // #957: a legend under the pie uses the whole bbox
  const minX = beside ? beside.cx - beside.r - 0.1 : bbox.minX;
  const maxX = beside ? Math.min(bbox.maxX, pieLegendRight(beside) + PIE_FRAME_MARGIN) : bbox.maxX;
  return { minX, maxX, minY: bbox.minY, maxY: bbox.maxY, full: bbox };
}

function pieLegendRight(lay: ReturnType<typeof computePieLayout>): number {
  const longest = Math.max(0, ...lay.slices.map((s) => estTextWidth(s.label, PIE_LEGEND_PT) / 72));
  return Math.max(...lay.legend.map((l) => l.x)) + PIE_LEGEND_INSET + longest;
}
