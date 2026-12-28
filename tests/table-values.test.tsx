// @vitest-environment jsdom
/**
 * table-values.test.tsx — tables that show values (ADR-0052): shades (`scale`), in-row bars (`bar`) and ratings (○◔◑◕●).
 * The notation, how cells are read, the colours, the placement, preview = PPTX (R8), the review, the edits and the form.
 */
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { join, resolve } from "path";
import JSZip from "jszip";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import i18n from "../src/i18n";
import { SlideCard } from "../src/components/SlidePreview";
import TableSection from "../src/components/slide-form/TableSection";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { autoSelectLayout, loadTemplate, findLayout, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { generatePptx } from "../src/engine/placeholder-filler";
import { deleteTableRows, insertTableColumn, rateCells } from "../src/engine/table-edit";
import { cellNumber, cellRating, cellShares, cellValues, hasRatings } from "../src/engine/table-values";
import { scaleSteps, shadeColor, strongColor } from "../src/engine/table-scale";
import { contrast, tableHeaderColors } from "../src/engine/table-colors";
import { highlightLine, highlightProblem, parseHighlightLine, tableCellStyles, type TableHighlight } from "../src/engine/table-highlight";
import { tableCellRects, computeColumnWidthsEmu, estimateTableRowHeightsIn } from "../src/engine/table-layout";
import { tableGrid } from "../src/engine/table-merge";
import { barColumns, shareIssues, tableAligns, tableVisuals, type TableSource } from "../src/engine/table-visuals";
import { textViolations } from "./helpers/office-rules";
import type { TableBlock } from "../src/engine/slide-schema";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LIGHT = { accent1: "0B6FB0", accent2: "C4461A", lt1: "FFFFFF", dk1: "2E3A46" };
const DARK = { accent1: "E3A63A", accent2: "9A9489", lt1: "26262C", dk1: "E8E6E1" };
const BOX = { x: 1, y: 1, w: 9, h: 3.5, fontSize: 16 };
const dir = resolve(__dirname, "../public/templates/slide");
const SALES = [["事業", "売上", "前年比"], ["法人", "128", "+12%"], ["個人", "64", "△6%"], ["海外", "0", "-"]];
const RATES = [["観点", "A", "B"], ["費用", "◔", "●"], ["早さ", "○", "◕ 実績が多い"]];
const src = (rows: string[][], highlights?: TableHighlight[]): TableSource => ({ rows, header: true, ...(highlights ? { highlights } : {}) });
function draw(t: TableSource, theme: Record<string, string> = LIGHT) {
  const head = tableHeaderColors(theme);
  const styles = tableCellStyles(t, tableGrid(t.rows, true), head, t.highlights, theme);
  return { styles, ...tableVisuals(t, BOX, styles, head, theme) };
}

describe("reading a cell", () => {
  it.each([["128", 128], ["1,200 円", 1200], ["△8%", -8], ["▲ 3.5", -3.5], ["-0.5", -0.5], ["+12%", 12], ["3.2億円", 3.2e8], ["8,000万円", 8e7], ["約 40 人", 40], ["**7**", 7]])("%s = %d", (text, n) => {
    expect(cellNumber(text)).toBeCloseTo(n);
  });
  it.each(["", "-", "◎ 0.6 億", "10〜20", "A案", "2026/4", "△"])("%j is not one number", (text) => {
    expect(cellNumber(text)).toBeUndefined();
  });
  it("words are steps only when one scale knows them all", () => {
    expect(cellValues(["高", "低", "", "中"])).toEqual([2, 0, undefined, 1]);
    expect(cellValues(["High", "low", "Medium"])).toEqual([2, 0, 1]);
    expect(cellValues(["高", "大"])).toEqual([undefined, undefined]);
    expect(cellValues(["高", "3"])).toEqual([undefined, 3]);
  });
  it("○ and ● are ratings only beside a partly filled circle", () => {
    expect(cellRating("◕ 実績あり")).toEqual({ quarters: 3, rest: "実績あり" });
    expect(cellRating("○あり")).toBeUndefined();
    expect(hasRatings(RATES)).toBe(true);
    expect(hasRatings([["a", "b"], ["○", "●"]])).toBe(false);
  });
});

describe("the notation", () => {
  it.each(["col=3 bar", "cell=2,2:6,7 scale", "row=2 scale accent3", "col=2 bar accent2"])("round-trips %s", (body) => {
    const r = parseHighlightLine(`<!-- highlight: ${body} -->`)!;
    expect("highlight" in r && highlightLine(r.highlight)).toBe(`<!-- highlight: ${body} -->`);
  });
  it("takes the colour before the style too, and refuses two styles", () => {
    expect(parseHighlightLine("<!-- highlight: col=3 accent2 bar -->")).toEqual({ highlight: { col: 3, color: "accent2", style: "bar" } });
    expect(parseHighlightLine("<!-- highlight: col=3 bar scale -->")).toHaveProperty("error");
    expect(parseHighlightLine("<!-- highlight: col=3 bars -->")).toHaveProperty("error");
  });
  it("survives Markdown → slide → Markdown", () => {
    const md = "# T\n\n| a | b |\n| --- | --- |\n| x | 3 |\n| y | 5 |\n<!-- highlight: col=2 bar -->\n<!-- highlight: cell=2,2:3,2 scale accent2 -->";
    expect(serializeMd(parseMd(md))).toContain(md.slice(5));
  });
  it("says which cells it cannot read", () => {
    const t = src([["a", "b"], ["x", "多め"], ["y", "5"]]);
    expect(highlightProblem(t, { col: 2, style: "bar" })).toContain("「多め」");
    expect(highlightProblem(t, { col: 1, style: "bar" })).toContain("ありません");
    expect(highlightProblem(src(SALES), { col: 3, style: "bar" })).toBeUndefined();
    expect(highlightProblem(src(SALES), { row: 2, style: "scale" })).toBeUndefined();
  });
});

describe("shades", () => {
  it("run from the lowest to the highest; mixed signs are measured from zero", () => {
    expect(scaleSteps([10, 20, undefined, 30])).toEqual([{ t: 0, negative: false }, { t: 0.5, negative: false }, undefined, { t: 1, negative: false }]);
    expect(scaleSteps([-4, 2])).toEqual([{ t: 1, negative: true }, { t: 0.5, negative: false }]);
    expect(scaleSteps([5, 5])[0]).toEqual({ t: 0.5, negative: false });
  });
  it.each([["light", LIGHT], ["dark", DARK]])("%s table: every step is a theme colour, stronger than the one before, with readable text", (_n, theme) => {
    const base = theme.lt1;
    for (const a of ["accent1", "accent2"] as const) {
      const c = [0, 0.25, 0.5, 0.75, 1].map((t) => shadeColor({ hex: theme[a], scheme: { val: a } }, t, base));
      expect(c.every((x) => x.scheme?.val === a)).toBe(true);
      const gaps = c.map((x) => contrast(x.hex, base));
      if (theme === LIGHT) expect(gaps).toEqual([...gaps].sort((p, q) => p - q));
      expect(gaps[4]).toBeGreaterThanOrEqual(3);
    }
    const rows = [["k", "v"], ...Array.from({ length: 11 }, (_, i) => [`r${i}`, String(i * 10 - 30)])];
    const { styles } = draw(src(rows, [{ col: 2, style: "scale" }]), theme);
    for (const row of styles.slice(1)) expect(contrast(row[1].fill.hex, row[1].text.hex)).toBeGreaterThanOrEqual(4.5);
    expect(styles[0][1].fill.hex).toBe(theme.accent1); // the header keeps its own colour
  });
  it("an emphasis on a shaded cell is a line, whichever is written first", () => {
    const t = [["k", "v"], ["a", "1"], ["b", "9"]];
    for (const hs of [[{ col: 2, style: "scale" }, { cell: { row: 3, col: 2 } }], [{ cell: { row: 3, col: 2 } }, { col: 2, style: "scale" }]] as TableHighlight[][]) {
      const { styles } = draw(src(t, hs));
      expect(styles[2][1].fill.hex).toBe(strongColor({ hex: LIGHT.accent1 }, "FFFFFF").hex);
      expect(styles[2][1].outline.t?.hex).toBe(LIGHT.dk1);
    }
  });
});

describe("placement", () => {
  it("a bar's length is its value, from one zero line, and stays in its cell", () => {
    const t = src(SALES, [{ col: 2, style: "bar" }, { col: 3, style: "bar" }]);
    const { shapes, cells } = draw(t);
    const rects = tableCellRects(SALES, { ...BOX, bars: barColumns(t) });
    const own = (c: number) => shapes.filter((s) => s.c === c && s.box.w > 0.02);
    expect(own(1).map((s) => s.r)).toEqual([1, 2]); // 0 has no bar
    expect(own(1)[0].box.w / own(1)[1].box.w).toBeCloseTo(2);
    const [plus, minus] = own(2);
    expect(minus.box.x + minus.box.w).toBeCloseTo(plus.box.x);
    expect(plus.box.w / minus.box.w).toBeCloseTo(2);
    expect(plus.color).not.toEqual(minus.color);
    for (const s of shapes) {
      const r = rects[s.r][s.c];
      expect(s.box.x).toBeGreaterThanOrEqual(r.x + r.w - cells[s.r][s.c].padR - 1e-6); // right of the number
      expect(s.box.x + s.box.w).toBeLessThanOrEqual(r.x + r.w);
    }
    expect(cells[1][1]).toMatchObject({ text: "128", align: "right" });
    expect(tableAligns(t)).toEqual(["auto", "left", "left"]);
  });
  it("a highlighted row keeps full bars, in its own colour if it names one; the others step back", () => {
    const bars = (hs: TableHighlight[]) => draw(src(SALES, [{ col: 2, style: "bar" }, ...hs])).shapes.map((s) => s.color.hex);
    const [plain] = bars([]);
    expect(bars([])).toEqual([plain, plain]);
    const [on, off] = bars([{ row: 2 }]);
    expect(on).toBe(plain);
    expect(contrast(off, "FFFFFF")).toBeLessThan(contrast(on, "FFFFFF"));
    expect(bars([{ row: 2, color: "accent2" }])[0]).toBe(LIGHT.accent2);
    expect(bars([{ row: 4 }])).toEqual([plain, plain]); // 0 and "-": that row has a value, but no bar
    expect(bars([{ col: 1 }])).toEqual([plain, plain]);
  });
  it("a rating takes the glyph's place; words after it stay beside the circle", () => {
    const { shapes, cells } = draw(src(RATES));
    expect(shapes.map((s) => s.kind === "circle" && s.quarters)).toEqual([1, 4, 0, 3]);
    expect(cells[1][1].text).toBe("");
    const last = shapes[3].box, rect = tableCellRects(RATES, BOX)[2][2];
    expect(cells[2][2].text).toBe("実績が多い");
    expect(rect.x + cells[2][2].padL).toBeGreaterThan(last.x + last.w);
    expect(tableAligns(src(RATES))).toEqual(["auto", "center", "auto"]);
    expect(tableAligns({ ...src(RATES), align: ["auto", "right"] })[1]).toBe("right");
  });
  const SHARES = [["項目", "満足 / 普通 / 不満"], ["味", "61 / 27 / 12"], ["量", "50 / 49 / 0.4"], ["価格", "-"]];
  it("a bar split into shares: parts add up to the bar, amounts inside, the header is the key", () => {
    const t = src(SHARES, [{ col: 2, style: "bar" }]);
    const { shapes, cells } = draw(t);
    const row = (r: number) => shapes.flatMap((s) => (s.kind === "bar" && s.r === r ? [s] : []));
    expect(row(0).map((s) => s.label?.text)).toEqual(["満足", "普通", "不満"]);
    expect(row(1).map((s) => s.label?.text)).toEqual(["61", "27", "12"]);
    expect(row(1).map((s) => s.color)).toEqual(row(0).map((s) => s.color));
    expect(row(1)[0].box.w / row(1)[2].box.w).toBeCloseTo(61 / 12);
    expect(row(1)[1].box.x).toBeCloseTo(row(1)[0].box.x + row(1)[0].box.w);
    expect(cells.map((r) => r[1].text)).toEqual(["", "", "", "-"]);
    for (const s of [...row(0), ...row(1)]) expect(contrast(s.color.hex, s.label!.color.hex)).toBeGreaterThanOrEqual(4.5);
    // 0.4 % has no room for its number: said, not hidden
    expect(shareIssues(t, BOX).map((i) => i.message)).toEqual([expect.stringContaining("3 行 2 列")]);
    expect(shareIssues(src(SHARES.slice(0, 2), t.highlights), BOX)).toEqual([]);
    expect(cellShares("61 / -3")).toBeUndefined();
  });
  it("a table without any of these is laid out as before", () => {
    const { shapes } = draw(src([["a", "b"], ["○", "128"]]));
    expect(shapes).toEqual([]);
    expect(computeColumnWidthsEmu(SALES, 9, [])).toEqual(computeColumnWidthsEmu(SALES, 9));
    expect(estimateTableRowHeightsIn(SALES, 9, 0, 11, [])).toEqual(estimateTableRowHeightsIn(SALES, 9));
  });
});

const MD = `# 比較

| 事業 | 売上 | 前年比 | 評価 | 来店 |
| --- | --- | --- | --- | --- |
| 法人 | 128 | +12% | ◕ | 40 |
| 個人 | 64 | △6% | ○ | 12 |
| 海外 | 32 | +3% | ● | 25 |
<!-- highlight: col=2 bar -->
<!-- highlight: col=3 bar accent2 -->
<!-- highlight: col=5 scale -->`;

describe("a whole slide", () => {
  const loaded: [string, TemplateData][] = [];
  beforeAll(async () => {
    await i18n.changeLanguage("ja");
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".pptx"))) loaded.push([f, await loadTemplate(readFileSync(join(dir, f)))]);
  });
  it("the preview draws what the export writes on all 6 templates (R8)", async () => {
    expect(loaded).toHaveLength(6);
    for (const [name, tpl] of loaded) {
      const deck = parseMd(MD);
      const layout = findLayout(tpl, autoSelectLayout(deck.slides[0], 0, 1, buildCatalog(tpl)))!;
      const zip = await JSZip.loadAsync(await generatePptx(deck, tpl));
      const xml = await zip.file("ppt/slides/slide1.xml")!.async("string");
      const sps = [...xml.matchAll(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*name="(Bar|Circle|Filled part)"[\s\S]*?<\/p:sp>/g)].map((m) => ({ name: m[1], xml: m[0] }));
      const host = document.createElement("div");
      host.innerHTML = renderToStaticMarkup(<SlideCard slide={deck.slides[0]} slideIndex={0} layout={layout} scale={72} isActive={false} themeColors={tpl.themeColors} themeFonts={tpl.themeFonts} />);
      const svg = host.querySelector("[data-table-shapes]")!;
      const box = (() => { const m = xml.match(/<p:graphicFrame>[\s\S]*?<a:off x="(\d+)" y="(\d+)"/)!; return { x: +m[1], y: +m[2] }; })();
      const off = (s: string) => s.match(/<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/)!.slice(1).map(Number);
      const rects = [...svg.querySelectorAll("rect")];
      const bars = sps.filter((s) => s.name === "Bar");
      expect(bars.length, name).toBe(7); // 3 + 3 + the zero line
      expect(rects.length, name).toBe(7);
      bars.forEach((b, i) => {
        const [x, y, w, h] = off(b.xml);
        const at = (a: string) => Number(rects[i].getAttribute(a)) * 914400;
        for (const [want, got] of [[x - box.x, at("x")], [y - box.y, at("y")], [w, at("width")], [h, at("height")]]) expect(Math.abs(want - got), name).toBeLessThan(2);
      });
      expect(sps.filter((s) => s.name === "Circle")).toHaveLength(3);
      expect(sps.filter((s) => s.name === "Filled part").map((s) => s.xml.match(/adj2" fmla="val (\d+)/)![1])).toEqual(["10800000"]); // ◕ ends at 9 o'clock
      expect([...svg.querySelectorAll("[data-rating]")].map((g) => g.getAttribute("data-rating"))).toEqual(["3", "0", "4"]);
      expect(textViolations(xml), name).toEqual([]);
      const ids = [...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size, name).toBe(ids.length);
      expect(xml).toContain('descr="表の評価。法人 評価 75%、個人 評価 0%、海外 評価 100%"');
      expect(diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts).filter((i) => i.id.startsWith("table")), name).toEqual([]);
    }
  });
});

describe("a line break in a cell (#1216)", () => {
  const BR = "# T\n\n| 工程 | 内容 |\n| --- | --- |\n| **受注**<br>電話 | 手で写す<br/>1日に30件の聞き直し |\n| `<br>` | x |";
  it("is two lines in the preview and the PPTX, and stays `<br>` in the Markdown", async () => {
    const tpl = await loadTemplate(readFileSync(join(dir, readdirSync(dir).find((f) => f.includes("Pitch"))!)));
    const deck = parseMd(BR);
    expect(serializeMd(deck)).toContain(BR.slice(5));
    const xml = await (await JSZip.loadAsync(await generatePptx(deck, tpl))).file("ppt/slides/slide1.xml")!.async("string");
    const tcs = [...xml.matchAll(/<a:tc[ >][\s\S]*?<\/a:tc>/g)].map((m) => m[0]);
    const words = (tc: string) => tc.replace(/<a:br>[\s\S]*?<\/a:br>/g, "|").replace(/<[^>]+>/g, "");
    expect(tcs.map(words)).toEqual(["工程", "内容", "受注|電話", "手で写す|1日に30件の聞き直し", "&lt;br&gt;", "x"]);
    const layout = findLayout(tpl, autoSelectLayout(deck.slides[0], 0, 1, buildCatalog(tpl)))!;
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(<SlideCard slide={deck.slides[0]} slideIndex={0} layout={layout} scale={72} isActive={false} themeColors={tpl.themeColors} themeFonts={tpl.themeFonts} />);
    expect([...host.querySelectorAll("td")].map((td) => td.querySelectorAll("br").length)).toEqual([0, 0, 1, 1, 0, 0]);
  });
  it("counts in the row height, and the widest line in the column width", () => {
    const [head, two, one] = estimateTableRowHeightsIn([["a", "b"], ["一行目<br>二行目", "x"], ["一行", "x"]], 9);
    expect(two).toBeGreaterThan(one * 1.5);
    expect(one).toBeCloseTo(head);
    expect(computeColumnWidthsEmu([["ab", "cd"], ["ab<br>cd", "abcd"]], 9)[0]).toBeLessThan(computeColumnWidthsEmu([["ab", "cd"], ["abcd", "abcd"]], 9)[0]);
  });
});

describe("edits", () => {
  const t = (): TableBlock => ({ ...parseMd(MD).slides[0].table! });
  const done = (e: ReturnType<typeof insertTableColumn>) => { if ("refused" in e) throw new Error(e.refused); return e.table; };
  it("keep the style on its cells, also when some cell is no number", () => {
    expect(done(insertTableColumn(t(), 1)).highlights).toEqual([{ col: 3, style: "bar" }, { col: 4, color: "accent2", style: "bar" }, { col: 6, style: "scale" }]);
    const range: TableBlock = { ...t(), highlights: [{ cell: { row: 2, col: 1, row2: 4, col2: 2 }, style: "scale" }] };
    expect(done(deleteTableRows(range, 1, 1)).highlights).toEqual([{ cell: { row: 2, col: 1, row2: 3, col2: 2 }, style: "scale" }]);
  });
  it("rate cells, keeping the words", () => {
    const out = rateCells({ rows: RATES, header: true, placeholderIdx: "1" }, { r1: 0, r2: 2, c1: 2, c2: 2 }, "◔");
    expect(out.rows.map((r) => r[2])).toEqual(["B", "◔", "◔ 実績が多い"]);
  });
});

describe("the slide form", () => {
  let root: Root | null = null;
  afterEach(async () => { if (root) await act(async () => root!.unmount()); root = null; document.body.innerHTML = ""; });
  it("adds shades, bars and ratings with buttons", async () => {
    let now = parseMd("# T\n\n| a | b | c |\n|---|---|---|\n| x | 3 | y |\n| z | 5 | w |").slides[0];
    function Host() {
      const [slide, set] = useState(now);
      return <TableSection slide={slide} layout={undefined} onChange={(s) => { now = s; set(s); }} />;
    }
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await act(async () => root!.render(<Host />));
    const button = (group: string, name: string) => [...document.querySelectorAll<HTMLButtonElement>(`[role="group"][aria-label="${group}"] button`)].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!;
    const click = (b: HTMLElement) => act(async () => b.click());
    const pick = (r: number, c: number) => act(async () => document.querySelector<HTMLElement>(`[data-cell="${r},${c}"]`)!.focus());
    const md = () => serializeMd({ slides: [now] });
    await pick(1, 2);
    expect(button("数字を見せる", "棒").disabled).toBe(true); // no numbers there
    await click(button("円の評価", "75% 塗った円"));
    expect(md()).toContain("| x | 3 | ◕ |");
    await pick(1, 1);
    await click(button("数字を見せる", "棒"));
    await click(button("数字を見せる", "棒")); // not twice
    await click(button("数字を見せる", "濃淡"));
    expect(md()).toContain("<!-- highlight: col=2 bar -->\n<!-- highlight: col=2 scale -->");
    expect(md().match(/highlight/g)).toHaveLength(2);
    expect(document.body.textContent).toContain("2 列目：棒");
  });
});
