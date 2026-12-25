/**
 * #945: 色を指定していない図の箱・線・文字を、テンプレのテーマ色から取る（表の見出し #869 と同じ取り方）。
 * 利用者が書いた色は変えない。テーマ色が読めない入力は従来の紺のまま。プレビューと PPTX は同じ色（R8）。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { DiagramSpecSchema } from "../src/engine/schema";
import { renderDiagramToSvg } from "../src/engine/svg-writer";
import { figureTheme } from "../src/engine/figure-backdrop";
import { figureColors } from "../src/engine/figure-colors";
import { tableHeaderColors } from "../src/engine/table-ooxml";
import { contrastRatio } from "../src/engine/layout-block-paint";
import { loadTemplate } from "../src/engine/template-loader";
import { generatePptx } from "../src/engine/placeholder-filler";
import { overlaySvgOptions } from "../src/components/diagram-overlay-transform";
import { parseMd } from "../src/engine/md-parser";

const DIR = resolve(__dirname, "../public/templates/slide");
const TEMPLATES = readdirSync(DIR).filter((f) => f.endsWith(".pptx"));
const THEME = { accent1: "C4461A", lt1: "FFFFFF", dk1: "2A1E24" };
const LEGACY = ["1E2761", "3B82F6", "94A3B8"];

const svgOf = (spec: object, themeColors?: Record<string, string>, page = "#FFFFFF") =>
  renderDiagramToSvg(DiagramSpecSchema.parse(spec), { transparent: true, omitTitle: true, theme: figureTheme(page, themeColors) }).toUpperCase();
const inkOf = (svg: string, label: string) => {
  const c = svg.match(new RegExp(`FILL="#?([0-9A-F]{6})"[^>]*>${label}<`))?.[1];
  if (!c) throw new Error(`no text run "${label}"`);
  return c;
};
const FLOW = { type: "flowchart", nodes: [{ id: "a", label: "AAA" }, { id: "b", label: "BBB" }], edges: [{ from: "a", to: "b" }] };

describe("#945 同梱テンプレ: 色無指定の flowchart はテーマ色", () => {
  it.each(TEMPLATES)("%s", async (file) => {
    const tpl = await loadTemplate(readFileSync(resolve(DIR, file)));
    const md = "# 図\n\n```mermaid\nflowchart LR\n  A[AAA] --> B[BBB]\n```\n";
    const zip = await JSZip.loadAsync(await generatePptx(parseMd(md), tpl));
    const xml = await zip.file("ppt/slides/slide1.xml")!.async("string");
    const head = tableHeaderColors(tpl.themeColors);
    const node = xml.split("<p:sp>").find((s) => s.includes(">AAA<"))!;
    const box = xml.split("<p:sp>").find((s) => s.includes(`<a:solidFill><a:srgbClr val="${head.fill}"/>`));
    expect(box).toBeDefined();
    const ink = node.match(/<a:rPr[\s\S]*?srgbClr val="([0-9A-F]{6})"/)![1];
    expect(ink).toBe(head.text);
    expect(contrastRatio(ink, head.fill)).toBeGreaterThanOrEqual(4.5);
    for (const c of LEGACY) expect(xml).not.toContain(c);
  });
});

describe("#945 利用者が書いた色は変えない", () => {
  it("塗り・線・枠・レーンの色", () => {
    const svg = svgOf({
      type: "flowchart",
      nodes: [{ id: "a", label: "AAA", lane: "l", style: { fill: "#123456" } }, { id: "b", label: "BBB", lane: "l", style: { font_color: "#FFEE00" } }],
      edges: [{ from: "a", to: "b", style: { color: "#AB12CD" } }],
      lanes: [{ id: "l", label: "LANE", style: { header_fill: "#0A7755" } }],
    }, THEME);
    for (const c of ["123456", "AB12CD", "0A7755"]) expect(svg).toContain(c);
    expect(inkOf(svg, "AAA")).toBe("FFFFFF"); // 塗りを選んだ箱の文字は従来どおり
    expect(inkOf(svg, "BBB")).toBe("FFEE00");
  });

  it("線種だけの指定（schema が既定の灰色を埋める）は色の指定とみなさない", () => {
    const svg = svgOf({ ...FLOW, edges: [{ from: "a", to: "b", style: { dash: true } }] }, THEME);
    expect(svg).not.toContain("94A3B8");
  });
});

describe("#945 テーマ色が読めないときは従来の色", () => {
  it.each([["なし", undefined], ["accent1 が無い", { lt1: "FFFFFF", dk1: "000000" }], ["dk1 が無い", { accent1: "C4461A", lt1: "FFFFFF" }]])("%s", (_n, colors) => {
    expect(figureColors(colors)).toBeUndefined();
    expect(svgOf(FLOW, colors)).toBe(svgOf(FLOW));
    expect(svgOf(FLOW)).toContain("1E2761");
  });
});

const TYPES: Record<string, object> = {
  sequence: { type: "sequence", nodes: [{ id: "a", label: "AAA" }, { id: "b", label: "BBB" }], edges: [{ from: "a", to: "b", label: "MSG" }], notes: [{ text: "NOTE", placement: "over", participants: ["a"], at: 1 }] },
  kpi: { type: "kpi", nodes: [], edges: [], kpi: { cards: [{ value: "V1", label: "CAP", delta: "UP", trend: "up" }, { value: "V2", label: "CAP2", delta: "DOWN", trend: "down" }] } },
  quadrant: { type: "quadrant", nodes: [], edges: [], quadrant: { q1: "Q1", q2: "Q2", q3: "Q3", q4: "Q4", points: [{ label: "PT", x: 0.5, y: 0.6 }] } },
};

describe.each([["明るい地", THEME, "#FFFFFF"], ["暗い地", { accent1: "E3A63A", lt1: "26262C", dk1: "E8E6E1" }, "#26262C"]])("#945 %s", (_n, colors, page) => {
  const c = figureColors(colors, page)!;
  it("箱・大きな面の文字と、面の上のアクセント・増減の色が 4.5:1 以上", () => {
    expect(contrastRatio(c.box.ink, c.box.fill)).toBeGreaterThanOrEqual(4.5);
    for (const ink of [c.surface.ink, c.surface.sub, c.surface.accent, c.surface.up, c.surface.down]) expect(contrastRatio(ink, c.surface.fill)).toBeGreaterThanOrEqual(4.5);
    expect(c.surface.up).not.toBe(c.surface.down);
  });
  it.each(Object.keys(TYPES))("%s に従来の紺・青が残らない", (type) => {
    const svg = svgOf(TYPES[type], colors, page);
    for (const hex of LEGACY) expect(svg).not.toContain(hex);
  });
  it("箱が後ろの色と同じになる面では、反対の色にする", () => {
    const on = figureColors(colors, `#${colors.accent1}`)!;
    expect(contrastRatio(on.box.fill, `#${colors.accent1}`)).toBeGreaterThanOrEqual(1.5);
    expect(contrastRatio(on.box.ink, on.box.fill)).toBeGreaterThanOrEqual(4.5);
  });
});

it("#945 プレビューの重ね描きは書き出しと同じテーマで塗る（R8）", () => {
  const spec = DiagramSpecSchema.parse(FLOW);
  expect(overlaySvgOptions(spec, undefined, undefined, spec, "#FFFFFF", THEME).theme).toEqual(figureTheme("#FFFFFF", THEME));
});

describe("#974 lt1 と dk1 が読めないほど近いテーマ（両方暗い）でも、図の箱は accent1", () => {
  const DARK = { accent1: "00BCEB", dk1: "282828", lt1: "0D274D" };
  it.each([["明るい地", "#FFFFFF"], ["暗い地", "#0D274D"], ["地の色が分からない", undefined]])("%s", (_n, page) => {
    const c = figureColors(DARK, page)!;
    expect(c.box.fill).toBe("#00BCEB");
    expect(contrastRatio(c.box.ink, c.box.fill)).toBeGreaterThanOrEqual(4.5);
    for (const ink of [c.surface.ink, c.surface.accent, c.surface.up, c.surface.down]) expect(contrastRatio(ink, c.surface.fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.line, page ?? "#FFFFFF")).toBeGreaterThanOrEqual(3);
    const svg = svgOf(FLOW, DARK, page);
    expect(svg).toContain("00BCEB");
    for (const hex of LEGACY) expect(svg).not.toContain(hex);
  });
  it("accent1 も暗いときは、箱の文字を白か黒の読める方にする", () => {
    const c = figureColors({ ...DARK, accent1: "1A2E4A" }, "#FFFFFF")!;
    expect(c.box.ink).toBe("#FFFFFF");
  });
});
