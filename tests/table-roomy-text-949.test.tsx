/**
 * #949: 枠に余裕のある表は、文字を本文サイズを上限に大きくし、行は伸ばしすぎず枠の上に寄せる。
 * 余裕の無い表・本文サイズの分からない呼び出しは従来どおり。プレビュー・PPTX・印の位置は同じ関数を読む（R8）。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { loadTemplate, findLayout } from "../src/engine/template-loader";
import { bodyPlaceholders } from "../src/engine/visual-placement";
import { estimateTableRowHeightsIn, tableCellRects, tableCellTextRects, tableFit, tableRowFloorEmu, tableRowHeightsEmu } from "../src/engine/table-layout";
import { tableGraphicFrameXml } from "../src/engine/table-ooxml";
import { tableResolver } from "../src/engine/figure-marks-layout";
import type { SlideIR } from "../src/engine/slide-schema";

const EMU = 914400;
const BOX = { x: 1, y: 1.5, w: 11, h: 4.5, fontSize: 18 };
const SHORT = [["項目", "現状"], ["売上", "1.2 億"], ["利益率", "8%"]];
const many = (n: number) => Array.from({ length: n }, (_, i) => [`項目${i}`, `${i}`]);
const rowsOf = (xml: string) => [...xml.matchAll(/<a:tr h="(\d+)">/g)].map((m) => Number(m[1]));
const total = (list: number[]) => list.reduce((a, b) => a + b, 0);

describe("#949 余裕のある表", () => {
  it("3 行の表は本文サイズまで大きくなり、行の高さに上限がつく", () => {
    const xml = tableGraphicFrameXml(SHORT, true, BOX, 2);
    expect([...new Set([...xml.matchAll(/sz="(\d+)"/g)].map((m) => m[1]))]).toEqual(["1800"]);
    const rows = rowsOf(xml);
    for (const h of rows) expect(h).toBeLessThan(tableRowFloorEmu(SHORT, BOX.h));
    expect(xml).toContain(`cy="${total(rows)}"`); // 枠の高さも表の高さ
    expect(xml).toContain(`y="${BOX.y * EMU}"`); // 枠の上に寄せる
  });

  it("本文サイズが 11pt 以下でも 11pt より小さくしない", () => {
    expect(tableFit(SHORT, { ...BOX, fontSize: 9 }).fontPt).toBe(11);
  });

  it("どの行数でも、大きくした表の見積もりは枠に収まる", () => {
    for (let n = 1; n <= 20; n++) {
      const f = tableFit(many(n), BOX);
      expect(f.fontPt).toBeGreaterThanOrEqual(11);
      if (f.roomy) expect(total(tableRowHeightsEmu(many(n), BOX))).toBeLessThanOrEqual(BOX.h * EMU + n);
    }
  });

  it("1 行だったセルを折り返させてまで大きくしない", () => {
    const rows = [["項目", "説明"], ["あ", "この説明は 11pt なら 1 行に入るが、18pt にすると折り返す長さ"]];
    const f = tableFit(rows, { ...BOX, w: 9 });
    expect(f.fontPt).toBeLessThan(18);
    expect(estimateTableRowHeightsIn(rows, 9, 0, f.fontPt)[1]).toBeCloseTo((f.fontPt * 1.2) / 72 + 0.1, 6);
  });

  it("長い行があるときは、その分を先に取って残りを等分する", () => {
    const rows = [["項目", "説明"], ["あ", "長い説明".repeat(120)], ["い", "短い"]];
    const heights = tableRowHeightsEmu(rows, BOX);
    expect(tableFit(rows, BOX).roomy).toBe(true);
    expect(heights[1]).toBeGreaterThan(heights[0]);
    expect(total(heights)).toBeLessThanOrEqual(BOX.h * EMU + 3);
  });
});

describe("#949 変えないもの", () => {
  it("行数の多い表と、本文サイズを渡さない呼び出しは従来と byte-identical", () => {
    const plain = { x: BOX.x, y: BOX.y, w: BOX.w, h: BOX.h };
    expect(tableGraphicFrameXml(many(15), true, BOX, 2)).toBe(tableGraphicFrameXml(many(15), true, plain, 2));
    expect(tableFit(many(15), BOX)).toEqual({ fontPt: 11, floorEmu: tableRowFloorEmu(many(15), BOX.h), roomy: false });
    expect(tableFit(SHORT, plain)).toEqual({ fontPt: 11, floorEmu: tableRowFloorEmu(SHORT, BOX.h), roomy: false });
  });
});

describe("#949 プレビュー・結合・印が一緒に動く（R8）", () => {
  it("プレビューの文字サイズと行の高さが PPTX と同じ", async () => {
    const tpl = await loadTemplate(readFileSync(resolve(__dirname, "../public/templates/slide/セールスピッチ_Pitch_TemplateOnly.pptx")));
    const name = "Table.1Table.Single+1Source";
    const layout = findLayout(tpl, name)!;
    const box = bodyPlaceholders(layout.placeholders)[0].style;
    const slide = { layout: name, placeholders: [], table: { rows: SHORT, header: true, placeholderIdx: "1" } } as unknown as SlideIR;
    const html = renderToStaticMarkup(<SlideCard slide={slide} slideIndex={0} totalSlides={1} layout={layout} masterBgColor={tpl.masterBgColor} scale={72} exportMode />);
    const xml = tableGraphicFrameXml(SHORT, true, box, 2);
    const pt = Number(xml.match(/sz="(\d+)"/)![1]) / 100;
    expect(pt).toBeGreaterThan(11);
    expect(html).toContain(`font-size:${pt}px`);
    expect([...html.matchAll(/<tr style="height:([\d.]+)px">/g)].map((m) => Math.round((Number(m[1]) / 72) * EMU))).toEqual(rowsOf(xml));
  });

  it("縦に結合した表も大きくなり、行の高さは枠に収まる", () => {
    const rows = [["区分", "項目", "値"], ["A", "x", "1"], ["^^", "y", "2"]];
    const xml = tableGraphicFrameXml(rows, true, BOX, 2);
    expect(xml).toContain(`rowSpan="2"`);
    expect(xml).toContain(`sz="1800"`);
    expect(total(rowsOf(xml))).toBeLessThan(BOX.h * EMU);
  });

  it("印は描いたセルの上に乗り、% は描いた表の高さで測る", () => {
    const heights = rowsOf(tableGraphicFrameXml(SHORT, true, BOX, 2)).map((h) => h / EMU);
    const { resolve: at, figure } = tableResolver({ rows: SHORT, header: true, placeholderIdx: "1" } as never, BOX);
    const cell = at({ shape: "rect", cell: { row: 3, col: 2 } } as never) as { y: number; h: number };
    expect(cell.y).toBeCloseTo(BOX.y + heights[0] + heights[1], 4);
    expect(cell.h).toBeCloseTo(heights[2], 4);
    expect(figure.h).toBeCloseTo(total(heights), 4);
    expect(tableCellRects(SHORT, BOX)[2][1].h).toBeCloseTo(heights[2], 4);
    expect(tableCellTextRects(SHORT, true, BOX)[2][1].h).toBeCloseTo((18 * 1.2) / 72, 6);
  });
});
