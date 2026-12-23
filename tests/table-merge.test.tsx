/**
 * table-merge.test.tsx — merged table cells (ADR-0046): a cell `<<` joins the one on its left, `^^` the one
 * above. One reading (tableGrid) drives the PPTX export, the preview, the size estimates and the marks (R8).
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { loadTemplate, findLayout, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { generatePptx } from "../src/engine/placeholder-filler";
import { deckPlanToDeck } from "../src/engine/deck-plan";
import { describeEditableData } from "../src/engine/chart-edit-ops";
import { bodyPlaceholders } from "../src/engine/visual-placement";
import { tableResolver } from "../src/engine/figure-marks-layout";
import { bodyRowTexts, isBandRow, strayMergeMessage, tableGrid } from "../src/engine/table-merge";
import { computeColumnWidthsEmu, computeNumericColumns, estimateTableRowHeightsIn, tableCellRects, tableRowFloorEmu, tableRowHeightsEmu } from "../src/engine/table-layout";
import { tableGraphicFrameXml } from "../src/engine/table-ooxml";

const BOX = { x: 1, y: 1.5, w: 10, h: 4 };
const TWO_TIER = [
  ["地域", "2025年", "<<", "備考"],
  ["^^", "上期", "下期", "^^"],
  ["東日本", "120", "135", "新店 2 件"],
  ["西日本", "98", "準備中", "<<"],
];
const MD = `# 地域別の売上\n\n| 地域 | 2025年 | << | 備考 |\n| --- | --- | --- | --- |\n| ^^ | 上期 | 下期 | ^^ |\n| 東日本 | 120 | 135 | 新店 2 件 |\n| 西日本 | 98 | 準備中 | << |`;

const spans = (rows: string[][], header = true) =>
  tableGrid(rows, header).at.flatMap((row, r) => row.filter((x, c) => x.r === r && x.c === c).map((x) => [x.text, x.r, x.c, x.rowSpan, x.colSpan]));
const cellTags = (xml: string) => (xml.match(/<a:tc(?: [^>]*)?>/g) ?? []).map((t) => t.slice(5, -1).trim());

describe("tableGrid — reading `<<` and `^^`", () => {
  it("horizontal, vertical and two-tier header", () => {
    expect(spans(TWO_TIER)).toEqual([
      ["地域", 0, 0, 2, 1], ["2025年", 0, 1, 1, 2], ["備考", 0, 3, 2, 1],
      ["上期", 1, 1, 1, 1], ["下期", 1, 2, 1, 1],
      ["東日本", 2, 0, 1, 1], ["120", 2, 1, 1, 1], ["135", 2, 2, 1, 1], ["新店 2 件", 2, 3, 1, 1],
      ["西日本", 3, 0, 1, 1], ["98", 3, 1, 1, 1], ["準備中", 3, 2, 1, 2],
    ]);
    const grid = tableGrid(TWO_TIER, true);
    expect(grid.headerRows).toBe(2);
    expect(grid.strays).toEqual([]);
    expect([0, 1, 2, 3].map((r) => isBandRow(grid, r))).toEqual([false, false, false, true]);
  });

  it("a block both ways: `^^` first, then `<<` or `^^`", () => {
    for (const fill of ["<<", "^^"]) {
      expect(spans([["h1", "h2", "h3"], ["A", "<<", "x"], ["^^", fill, "y"]]).slice(3)).toEqual([["A", 1, 0, 2, 2], ["x", 1, 2, 1, 1], ["y", 2, 2, 1, 1]]);
    }
  });

  it("markers that join nothing, or not a rectangle, stay text and are reported", () => {
    expect(tableGrid([["<<", "^^"], ["a", "b"]], true).strays.map((s) => [s.r, s.c])).toEqual([[0, 0], [0, 1]]);
    const l = [["h1", "h2"], ["A", "<<"], ["^^", "b"]]; // L-shaped
    expect(tableGrid(l, true).strays.map((s) => [s.r, s.c, s.text])).toEqual([[2, 0, "^^"]]);
    expect(strayMergeMessage(l, true)).toContain("3 行 1 列の「^^」");
    expect(strayMergeMessage(TWO_TIER, true)).toBeUndefined();
  });

  it("only a cell that is exactly the marker merges", () => {
    expect(tableGrid([["a", "`<<`"], ["x << y", "^"]], true).merged).toBe(false);
  });

  it("without merges the band and header rows are the previous ones", () => {
    const rows = [["a"], ["b"], ["c"], ["d"]];
    expect(rows.map((_, r) => isBandRow(tableGrid(rows, true), r))).toEqual([false, false, true, false]);
    expect(rows.map((_, r) => isBandRow(tableGrid(rows, false), r))).toEqual([true, false, true, false]);
  });
});

describe("sizes", () => {
  it("a cell merged across columns does not widen only its first column, and does not hide a numeric column", () => {
    const rows = [["a", "b", "c"], ["とても長い区分の見出しをここに書く", "<<", "<<"], ["1", "2", "3"]];
    const w = computeColumnWidthsEmu(rows, 9);
    expect(Math.max(...w) - Math.min(...w)).toBeLessThanOrEqual(3);
    expect(computeNumericColumns(rows, true)).toEqual([true, true, true]);
    expect(computeNumericColumns(TWO_TIER, true)).toEqual([false, true, true, false]);
  });

  it("merged text wraps in the combined width; a cell merged down adds the lack to its last row", () => {
    const long = "長い説明".repeat(20);
    const one = estimateTableRowHeightsIn([["a", "b"], ["x", "y"]], 4)[1];
    const across = estimateTableRowHeightsIn([["a", "b"], [long, "<<"]], 4)[1];
    expect(across).toBeCloseTo(one + 3 * (11 * 1.2) / 72, 6); // 160 columns / 51 per line → 4 lines
    const down = estimateTableRowHeightsIn([["a", "b"], [long, "1"], ["^^", "2"], ["x", "3"]], 4);
    expect(down[1]).toBeCloseTo(one, 6);
    expect(down[2]).toBeGreaterThan(one);
    expect(down[3]).toBeCloseTo(one, 6);
  });

  it("row heights: the even floor, unless a cell is merged down", () => {
    const plain = [["a", "b"], ["c", "<<"]];
    expect(tableRowHeightsEmu(plain, BOX)).toEqual([tableRowFloorEmu(plain, BOX.h), tableRowFloorEmu(plain, BOX.h)]);
    expect(tableRowHeightsEmu(TWO_TIER, BOX)).toEqual(TWO_TIER.map(() => tableRowFloorEmu(TWO_TIER, BOX.h)));
    const tall = [["a", "b"], ["長い説明".repeat(300), "1"], ["^^", "2"]];
    const h = tableRowHeightsEmu(tall, BOX);
    expect(h[2]).toBeGreaterThan(h[1]);
  });

  it("every position of a merged cell has the merged rect; a mark by text or position covers it", () => {
    const rects = tableCellRects(TWO_TIER, BOX);
    expect(rects[1][0]).toEqual(rects[0][0]);
    expect(rects[0][0].h).toBeCloseTo(BOX.h / 2, 5);
    expect(rects[0][1].w).toBeCloseTo(rects[1][1].w + rects[1][2].w, 9);
    const { resolve: at } = tableResolver({ rows: TWO_TIER, header: true, placeholderIdx: "1" }, BOX);
    const byText = at({ shape: "rect", text: "2025年" });
    expect(byText).toEqual(at({ shape: "rect", cell: { row: 1, col: 3 } }));
    expect((byText as { w: number }).w).toBeCloseTo(rects[0][1].w, 9);
    expect(at({ shape: "rect", text: "<<" })).toHaveProperty("missing");
  });
});

describe("PPTX", () => {
  it("writes native merged cells, one <a:tc> per grid position", () => {
    const tags = cellTags(tableGraphicFrameXml(TWO_TIER, true, BOX, 2));
    expect(tags).toEqual([
      'rowSpan="2"', 'gridSpan="2"', 'hMerge="1"', 'rowSpan="2"',
      'vMerge="1"', "", "", 'vMerge="1"',
      "", "", "", "",
      "", "", 'gridSpan="2"', 'hMerge="1"',
    ]);
    expect(cellTags(tableGraphicFrameXml([["A", "<<"], ["^^", "<<"]], false, BOX, 2))).toEqual([
      'rowSpan="2" gridSpan="2"', 'rowSpan="2" hMerge="1"', 'gridSpan="2" vMerge="1"', 'hMerge="1" vMerge="1"',
    ]);
  });

  it("the markers are not written as text, and a stray one is", () => {
    const xml = tableGraphicFrameXml(TWO_TIER, true, BOX, 2);
    expect(xml).not.toMatch(/&lt;&lt;|\^\^/);
    expect(tableGraphicFrameXml([["^^", "b"]], true, BOX, 2)).toContain("^^");
  });
});

describe("in a deck", () => {
  let tpl: TemplateData;
  beforeAll(async () => {
    tpl = await loadTemplate(readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")));
  });

  it("round-trips through Markdown unchanged", () => {
    const deck = parseMd(MD);
    expect(deck.slides[0].table?.rows).toEqual(TWO_TIER);
    expect(parseMd(serializeMd(deck)).slides[0].table?.rows).toEqual(TWO_TIER);
  });

  it("the preview draws the same cells, spans, alignment, header and heights as the export (R8)", () => {
    const layout = findLayout(tpl, "Table.1Table.Single+1Source")!;
    const box = bodyPlaceholders(layout.placeholders)[0].style;
    const slide = { ...parseMd(MD).slides[0], layout: layout.name };
    const html = renderToStaticMarkup(
      <SlideCard slide={slide} slideIndex={0} totalSlides={1} layout={layout} masterBgColor={tpl.masterBgColor} scale={96} exportMode />,
    );
    const xml = tableGraphicFrameXml(TWO_TIER, true, box, 2);
    const attr = (s: string, re: RegExp) => Number(re.exec(s)?.[1] ?? 1);
    const algn: Record<string, string> = { ctr: "center", r: "right" };
    const pptx = (xml.match(/<a:tc[ >].*?<\/a:tc>/g) ?? []).filter((t) => !/^<a:tc[^>]*Merge/.test(t)).map((t) => ({
      text: (t.match(/<a:t>([^<]*)/g) ?? []).map((x) => x.slice(5)).join(""),
      col: attr(t, /gridSpan="(\d+)"/), row: attr(t, /rowSpan="(\d+)"/),
      align: algn[/<a:pPr algn="(\w+)"/.exec(t)?.[1] ?? ""] ?? "left", bold: / b="1"/.test(t),
    }));
    const prev = (html.match(/<td.*?<\/td>/g) ?? []).map((t) => ({
      text: t.replace(/<[^>]+>/g, ""), col: attr(t, /colSpan="(\d+)"/i), row: attr(t, /rowSpan="(\d+)"/i),
      align: /text-align:(\w+)/.exec(t)![1], bold: /font-weight:700/.test(t),
    }));
    expect(prev).toEqual(pptx);
    expect(prev).toHaveLength(12);
    expect(prev.filter((c) => c.bold).map((c) => c.text)).toEqual(["地域", "2025年", "備考", "上期", "下期"]);
    const trH = (xml.match(/<a:tr h="(\d+)"/g) ?? []).map((t) => (Number(t.slice(9, -1)) / 914400) * 96);
    expect((html.match(/<tr style="height:([\d.]+)px/g) ?? []).map((t) => Number(/([\d.]+)px/.exec(t)![1]))).toEqual(trH);
  });

  it("generatePptx carries the merges; diagnostics stay silent, and warn on a stray marker", async () => {
    const deck = parseMd(MD);
    const zip = await JSZip.loadAsync(await generatePptx(deck, tpl));
    expect(await zip.file("ppt/slides/slide1.xml")!.async("string")).toContain('<a:tc gridSpan="2">');
    const ids = (md: string) => diagnoseDeck(parseMd(md), buildCatalog(tpl), tpl.layouts).filter((i) => i.id === "table-merge-invalid");
    expect(ids(MD)).toEqual([]);
    const bad = ids("# t\n\n| a | b |\n| --- | --- |\n| << | x |");
    expect(bad).toHaveLength(1);
    expect(bad[0].level).toBe("warn");
    expect(bad[0].message).toContain("2 行 1 列の「<<」");
  });

  it("a table turned into bullets repeats the text merged from above", () => {
    expect(bodyRowTexts([["分類", "品目"], ["果物", "りんご"], ["^^", "みかん"], ["合計", "<<"]], true)).toEqual([["果物", "りんご"], ["果物", "みかん"], ["合計"]]);
    const noTable = buildCatalog(tpl).filter((e) => e.role !== "table");
    const slide = deckPlanToDeck({ slides: [{ kind: "table", title: "t", headers: ["分類", "品目"], rows: [["果物", "りんご"], ["^^", "みかん"]] }] }, noTable).slides[0];
    expect(slide.table).toBeUndefined();
    expect(JSON.stringify(slide.placeholders)).toContain("果物：みかん");
  });

  it("the data listing explains the markers only when the table has them", () => {
    expect(describeEditableData(parseMd(MD).slides[0])).toContain('"<<" / "^^"');
    expect(describeEditableData(parseMd("# t\n\n| a | b |\n| --- | --- |\n| 1 | 2 |").slides[0])).not.toContain("^^");
  });
});
