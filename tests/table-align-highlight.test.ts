/**
 * table-align-highlight.test.ts — a table's `:-:` column alignment and `<!-- highlight: … -->` emphasis: the
 * notation, and the one decision (cellAlign / tableCellStyles) the PPTX export and the preview draw from.
 */
import { describe, it, expect } from "vitest";
import { parseMarkdownTable, tableToMarkdown } from "../src/engine/md-table";
import { cellAlign, computeNumericColumns, tableCellTextRects } from "../src/engine/table-layout";
import { tableGrid } from "../src/engine/table-merge";
import { tableGraphicFrameXml, tableHeaderColors } from "../src/engine/table-ooxml";
import { contrast } from "../src/engine/table-colors";
import { ACCENTS, highlightLine, highlightProblem, parseHighlightLine, tableCellStyles, type TableHighlight } from "../src/engine/table-highlight";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadTemplate } from "../src/engine/template-loader";

const ROWS = [["観点", "A 案", "B 案", "費用"], ["期間", "○", "◎", "120"], ["拡張", "◎", "○", "80"], ["負荷", "△", "◎", "95"]];
const BOX = { x: 1, y: 1, w: 8, h: 3 };
const LIGHT = { accent1: "0B6FB0", accent2: "C4461A", lt1: "FFFFFF", dk1: "2E3A46" };
const DARK = { accent1: "E3A63A", accent2: "9A9489", lt1: "26262C", dk1: "E8E6E1" };
const styles = (hs: TableHighlight[], theme?: Record<string, string>, rows = ROWS) =>
  tableCellStyles({ rows, header: true }, tableGrid(rows, true), tableHeaderColors(theme), hs, theme);
const cells = (xml: string) => [...xml.matchAll(/<a:tr [\s\S]*?<\/a:tr>/g)].map((tr) => tr[0].match(/<a:tc[ >][\s\S]*?<\/a:tc>/g)!);

describe("column alignment", () => {
  it("reads the separator and writes it back", () => {
    const md = "| a | b | c | d |\n| :-- | :-: | --: | --- |\n| 1 | 2 | 3 | 4 |";
    const t = parseMarkdownTable(md.split("\n"))!;
    expect(t.align).toEqual(["left", "center", "right", "auto"]);
    expect(tableToMarkdown(t.rows, t.align)).toBe(md);
  });
  it("a plain separator says nothing, and a short one leaves the rest auto", () => {
    expect(parseMarkdownTable(["| a | b |", "|---|---|"])).not.toHaveProperty("align");
    expect(parseMarkdownTable(["| a | b |", "|:-:|"])!.align).toEqual(["center", "auto"]);
  });
  it("wins over the numeric column rule; auto keeps it", () => {
    const grid = tableGrid(ROWS, true);
    const num = computeNumericColumns(ROWS, true);
    const at = (r: number, align?: ("auto" | "left" | "center")[]) => grid.at[r].map((c) => cellAlign(grid, c, num, align));
    expect(at(1)).toEqual(["left", "left", "left", "right"]);
    expect(at(1, ["auto", "center", "center", "auto"])).toEqual(["left", "center", "center", "right"]);
    expect(at(0, ["auto", "center", "center", "left"])).toEqual(["left", "center", "center", "left"]);
  });
  it("a merged header stays centred, a merged body cell takes its first column's", () => {
    const rows = [["x", "y", "<<"], ["1", "準備中", "<<"]];
    const grid = tableGrid(rows, true);
    expect(cellAlign(grid, grid.at[0][1], [], ["left", "left", "left"])).toBe("center");
    expect(cellAlign(grid, grid.at[1][1], [], ["left", "center", "right"])).toBe("center");
  });
  it("is what the export writes and where the marks look for the text", () => {
    const align = ["auto", "center", "auto", "auto"] as const;
    const xml = cells(tableGraphicFrameXml(ROWS, true, BOX, 1, undefined, undefined, { align }));
    expect(xml.map((r) => r[1].includes(`algn="ctr"`))).toEqual([true, true, true, true]);
    expect(xml[1][2]).not.toContain("algn=");
    expect(tableCellTextRects(ROWS, true, BOX, align)[1][1].x).toBeGreaterThan(tableCellTextRects(ROWS, true, BOX)[1][1].x);
  });
});

describe("the highlight line", () => {
  it.each(["col=3", "row=4 accent2", "cell=2,3", "cell=2,1:2,3 accent6", `cell="◎ 4 か月"`])("round-trips %s", (body) => {
    const r = parseHighlightLine(`<!-- highlight: ${body} -->`)!;
    expect("highlight" in r && highlightLine(r.highlight)).toBe(`<!-- highlight: ${body} -->`);
  });
  it.each(["", "col=0", "cell=0,1", "col=2 red", "col=2 #FF0000", "col=2 accent1 accent2", "B 案", `cell=""`])("refuses %j with a reason", (body) => {
    expect(parseHighlightLine(`<!-- highlight: ${body} -->`)).toHaveProperty("error");
  });
  it("is null for any other line, and says why it draws nothing", () => {
    expect(parseHighlightLine("<!-- mark: rect cell=1,1 -->")).toBeNull();
    const t = { rows: ROWS, header: true };
    expect(highlightProblem(t, { col: 3 })).toBeUndefined();
    expect(highlightProblem(t, { col: 5 })).toContain("5 列目");
    expect(highlightProblem(t, { row: 9 })).toContain("9 行目");
    expect(highlightProblem(t, { text: "D 案" })).toContain("D 案");
  });
});

describe("tableCellStyles", () => {
  it("a column: tinted body, solid header, outlined on its outer edges and the neighbours' shared ones", () => {
    const s = styles([{ col: 3, color: "accent2" }], LIGHT);
    expect(s[0][2].fill).toEqual({ hex: "C4461A", scheme: { val: "accent2" } });
    expect(s.slice(1).map((r) => r[2].fill.scheme)).toEqual(Array(3).fill({ val: "accent2", lumMod: 0.2, lumOff: 0.8 }));
    expect(s.map((r) => Object.keys(r[2].outline).sort().join(""))).toEqual(["lrt", "lr", "lr", "blr"]);
    expect(s.map((r) => [Object.keys(r[1].outline), Object.keys(r[3].outline)])).toEqual(Array(4).fill([["r"], ["l"]]));
    expect(s[1][1].fill).toEqual(styles([], LIGHT)[1][1].fill);
  });
  it("in the header's own colour the header keeps its thin lines, so its cells stay apart", () => {
    const s = styles([{ col: 3 }], LIGHT);
    expect(s[0].map((c) => c.outline)).toEqual([{}, {}, {}, {}]);
    expect(Object.keys(s[1][2].outline).sort().join("")).toBe("lr");
  });
  it("a cell: only its fill, no outline; the later one wins", () => {
    const s = styles([{ col: 3 }, { cell: { row: 2, col: 3 }, color: "accent2" }, { text: "80" }], LIGHT);
    expect(s[1][2].fill.scheme!.val).toBe("accent2");
    expect(s[2][2].fill.scheme!.val).toBe("accent1");
    expect(s[2][3].outline).toEqual({ l: { hex: "0B6FB0", scheme: { val: "accent1" } } });
  });
  it("a merged cell is coloured whole", () => {
    const s = styles([{ cell: { row: 2, col: 2 } }], LIGHT, [["a", "b", "c"], ["x", "y", "<<"], ["z", "1", "2"]]);
    expect(s[1][2].fill).toEqual(s[1][1].fill);
  });
  it("a dark table gets a dark tint, and one without a theme fixed colours", () => {
    expect(styles([{ col: 2 }], DARK)[1][1].fill.scheme).toMatchObject({ val: "accent1", lumMod: 0.5 });
    expect(styles([{ col: 2 }])[1][1].fill).not.toHaveProperty("scheme");
  });
  it("a highlight that points nowhere changes nothing", () => {
    expect(styles([{ col: 9 }], LIGHT)).toEqual(styles([], LIGHT));
  });
  it("text stays readable, and the tint visible, in every bundled template and accent", async () => {
    const dist = (a: string, b: string) => Math.max(...[0, 2, 4].map((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16))));
    const bad: string[] = [];
    const dir = resolve(__dirname, "../public/templates/slide");
    const files = readdirSync(dir).filter((f) => f.endsWith(".pptx"));
    expect(files.length).toBeGreaterThan(5);
    const templates = await Promise.all(files.map(async (id) => ({ id, theme: (await loadTemplate(readFileSync(join(dir, id)))).themeColors })));
    for (const { id, theme } of templates) for (const color of ACCENTS) {
      const plain = styles([], theme);
      const s = styles([{ col: 3, color }], theme);
      if (contrast(s[0][2].fill.hex, s[0][2].text.hex) < 4.5) bad.push(`${id} ${color} header`);
      if (contrast(s[1][2].fill.hex, s[1][2].text.hex) < 4.5) bad.push(`${id} ${color} body`);
      for (const r of [1, 2]) if (dist(s[r][2].fill.hex, plain[r][2].fill.hex) < 10) bad.push(`${id} ${color} tint row ${r}`);
    }
    expect(bad).toEqual([]);
  });
});
