// @vitest-environment jsdom
/**
 * table-look-slide.test.tsx — a table's alignment and highlights through a whole slide (ADR-0050): Markdown → SlideIR →
 * Markdown, the preview against the PPTX (R8), the diagnostics, the edits that move rows / columns, and the slide form.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import i18n from "../src/i18n";
import { SlideCard } from "../src/components/SlidePreview";
import TableSection from "../src/components/slide-form/TableSection";
import { parseMd, parseMdReport } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { autoSelectLayout, loadTemplate, findLayout, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { diagnoseDeck, parseNoticesToIssues } from "../src/engine/deck-diagnostics";
import { generatePptx } from "../src/engine/placeholder-filler";
import { deleteTableColumns, deleteTableRows, insertTableColumn, insertTableRow, setTableCell, type TableEdit } from "../src/engine/table-edit";
import type { SlideIR, TableBlock } from "../src/engine/slide-schema";
import { slideFigures } from "../src/engine/slide-figures";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TABLE = "| 観点 | A 案 | B 案 | 件数 |\n| --- | :-: | :-: | --- |\n| 費用 | △ | ◎ | 12 |\n| 期間 | ○ | ◎ | 8 |\n<!-- highlight: col=3 -->\n<!-- highlight: cell=2,2 accent2 -->";
const MD = `# 比較\n\n${TABLE}`;
const table = (md: string): TableBlock => parseMd(md).slides[0].table!;
const pptx = (name: string) => readFileSync(resolve(__dirname, "../public/templates/slide", name));

let pitch: TemplateData, dark: TemplateData;
beforeAll(async () => {
  await i18n.changeLanguage("ja");
  [pitch, dark] = await Promise.all([loadTemplate(pptx("セールスピッチ_Pitch_TemplateOnly.pptx")), loadTemplate(pptx("エグゼクティブ_Executive_TemplateOnly.pptx"))]);
});

describe("Markdown ⇄ slide", () => {
  it("keeps the alignment and the highlights", () => {
    expect(table(MD)).toMatchObject({ align: ["auto", "center", "center", "auto"], highlights: [{ col: 3 }, { cell: { row: 2, col: 2 }, color: "accent2" }] });
    expect(serializeMd(parseMd(MD))).toContain(TABLE);
  });
  it("beside marks in any order, beside text, in a column, and for the 2nd table", () => {
    const mark = `<!-- mark: rect cell=2,3 -->`;
    const mixed = MD.replace("<!-- highlight: col=3 -->", `${mark}\n<!-- highlight: col=3 -->`);
    for (const md of [mixed, `# T\n\n- 本文\n\n${TABLE}`, `# T\n\n<!-- col -->\n- 左\n\n<!-- col -->\n${TABLE}`, `# T\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n${TABLE}`]) {
      const slide = parseMd(md).slides[0];
      const again = parseMd(serializeMd({ slides: [slide] })).slides[0];
      const tables = (s: SlideIR) => slideFigures(s).filter((f) => f.kind === "table");
      expect(tables(slide).at(-1)).toMatchObject({ align: ["auto", "center", "center", "auto"], highlights: [{ col: 3 }, { color: "accent2" }] });
      expect(tables(again)).toEqual(tables(slide));
    }
    expect(table(mixed).marks).toHaveLength(1);
  });
  it("a table that says nothing has neither field", () => {
    const t = table("# T\n\n| a |\n|---|\n| 1 |");
    expect(t).not.toHaveProperty("align");
    expect(t).not.toHaveProperty("highlights");
  });
});

describe("never silent", () => {
  const dropped = (md: string) => {
    const { deck, notices } = parseMdReport(md);
    return [...parseNoticesToIssues(deck, notices), ...diagnoseDeck(deck, buildCatalog(pitch), pitch.layouts)].filter((i) => i.id === "table-highlight-invalid").map((i) => i.message);
  };
  it("reports a wrong colour, no table above, a line that is no table, and a place outside", () => {
    const t = "# T\n\n| a | b |\n|---|---|\n| 1 | 2 |\n";
    expect(dropped(`${t}<!-- highlight: col=2 red -->`)).toEqual([expect.stringContaining("red")]);
    expect(dropped("# T\n\n- 本文\n<!-- highlight: col=2 -->")).toEqual([expect.stringContaining("直前に表がありません")]);
    expect(dropped("# T\n\n<!-- col -->\n- 本文\n<!-- highlight: col=2 -->\n\n<!-- col -->\n- b")).toEqual([expect.stringContaining("直前に表がありません")]);
    expect(dropped("# T\n\n| a | b |\n<!-- highlight: col=2 -->")).toEqual([expect.stringContaining("表になっていません")]);
    expect(dropped(`${t}<!-- highlight: col=5 -->`)).toEqual([expect.stringContaining("5 列目")]);
    expect(dropped(`${t}<!-- highlight: col=2 -->`)).toEqual([]);
  });
});

describe("the preview draws what the export writes (R8)", () => {
  it.each(["light", "dark"])("%s template: alignment, fills and outlines, cell by cell", async (which) => {
    const tpl = which === "light" ? pitch : dark;
    const deck = parseMd(MD);
    const zip = await JSZip.loadAsync(await generatePptx(deck, tpl));
    const xml = await zip.file("ppt/slides/slide1.xml")!.async("string");
    const tcs = [...xml.matchAll(/<a:tc[ >][\s\S]*?<\/a:tc>/g)].map((m) => m[0]);
    const layout = findLayout(tpl, autoSelectLayout(deck.slides[0], 0, 1, buildCatalog(tpl)))!;
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(<SlideCard slide={deck.slides[0]} slideIndex={0} layout={layout} scale={72} isActive={false} themeColors={tpl.themeColors} themeFonts={tpl.themeFonts} />);
    const tds = [...host.querySelectorAll<HTMLElement>("td")];
    expect(tds).toHaveLength(12);
    expect(tcs).toHaveLength(12);
    tcs.forEach((tc, i) => {
      const algn = tc.match(/algn="(\w+)"/)?.[1] ?? "l";
      expect(tds[i].style.textAlign, `cell ${i}`).toBe({ l: "left", ctr: "center", r: "right" }[algn]);
      for (const [tag, side] of [["lnL", "Left"], ["lnR", "Right"], ["lnT", "Top"], ["lnB", "Bottom"]] as const) {
        const line = tc.match(new RegExp(`<a:${tag} w="(\\d+)"[^>]*>(?:<a:(noFill)/>)?`))!;
        const want = line[2] ? "" : line[1] === "25400" ? "2px" : "1px"; // 縦の罫線は引かない
        expect(tds[i].style[`border${side}Width`], `cell ${i} ${side}`).toBe(want);
      }
    });
    expect(tcs[2]).toContain(`<a:schemeClr val="accent1"/></a:solidFill></a:tcPr>`);
    expect(tcs[6]).toContain(which === "light" ? `<a:schemeClr val="accent1"><a:lumMod val="20000"/><a:lumOff val="80000"/></a:schemeClr>` : `<a:schemeClr val="accent1"><a:lumMod val="50000"/></a:schemeClr>`);
    expect(tds[6].style.background).not.toBe(tds[4].style.background);
  });
});

describe("edits keep the look on its cells", () => {
  const done = (e: TableEdit): TableBlock => { if ("refused" in e) throw new Error(e.refused); return e.table; };
  const t = () => table(MD);
  it("columns", () => {
    expect(done(insertTableColumn(t(), 1))).toMatchObject({ align: ["auto", "auto", "center", "center", "auto"], highlights: [{ col: 4 }, { cell: { row: 2, col: 3 } }] });
    const gone = done(deleteTableColumns(t(), 2, 2));
    expect(gone.align).toEqual(["auto", "center", "auto"]);
    expect(gone.highlights).toEqual([{ cell: { row: 2, col: 2 }, color: "accent2" }]);
    expect(done(deleteTableColumns(t(), 1, 2))).not.toHaveProperty("align");
  });
  it("rows and text", () => {
    expect(done(insertTableRow(t(), 1)).highlights).toEqual([{ col: 3 }, { cell: { row: 3, col: 2 }, color: "accent2" }]);
    expect(done(deleteTableRows(t(), 1, 1)).highlights).toEqual([{ col: 3 }]);
    const byText = { ...t(), highlights: [{ text: "△" }, { col: 9 }] };
    expect(done(setTableCell(byText, 1, 1, "×")).highlights).toEqual([{ cell: { row: 2, col: 2 } }, { col: 9 }]);
    expect(done(setTableCell(byText, 1, 0, "金額")).highlights).toEqual(byText.highlights);
  });
});

describe("the slide form", () => {
  let root: Root | null = null;
  afterEach(async () => { if (root) await act(async () => root!.unmount()); root = null; document.body.innerHTML = ""; });
  async function open(md: string) {
    const onChange = vi.fn();
    let now = parseMd(md).slides[0];
    function Host() {
      const [slide, set] = useState(now);
      return <TableSection slide={slide} layout={undefined} onChange={(s) => { onChange(); now = s; set(s); }} />;
    }
    const host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    await act(async () => root!.render(<Host />));
    const button = (group: string, name: string) => [...document.querySelectorAll<HTMLButtonElement>(`[role="group"][aria-label="${group}"] button`)].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!;
    const click = (b: HTMLElement) => act(async () => b.click());
    const pick = (r: number, c: number) => act(async () => document.querySelector<HTMLElement>(`[data-cell="${r},${c}"]`)!.focus());
    return { onChange, button, click, pick, md: () => serializeMd({ slides: [now] }) };
  }
  it("aligns the selected column and highlights it, then recolours and removes", async () => {
    const f = await open("# T\n\n| a | b |\n|---|---|\n| x | y |");
    expect(f.button("揃え", "中央").disabled).toBe(true);
    await f.pick(1, 1);
    await f.click(f.button("揃え", "中央"));
    await f.click(f.button("色で強調", "列"));
    await f.click(f.button("色で強調", "列")); // not twice
    expect(f.md()).toContain("| --- | :-: |\n| x | y |\n<!-- highlight: col=2 -->");
    expect(f.md().match(/highlight/g)).toHaveLength(1);
    expect(f.button("揃え", "中央").getAttribute("aria-pressed")).toBe("true");
    await f.click(f.button("色", "アクセント 2"));
    expect(f.md()).toContain("<!-- highlight: col=2 accent2 -->");
    await f.click(document.querySelector<HTMLElement>('[aria-label="この色を削除"]')!);
    await f.click(f.button("揃え", "自動"));
    expect(f.md()).toContain("| --- | --- |");
    expect(f.md()).not.toContain("highlight");
  });
  it("opening and selecting changes nothing", async () => {
    const f = await open(MD);
    await f.pick(1, 1);
    expect(f.onChange).not.toHaveBeenCalled();
    expect(document.querySelectorAll("[data-highlight]")).toHaveLength(2);
  });
});
