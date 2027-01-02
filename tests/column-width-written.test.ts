/**
 * column-width-written.test.ts — 原稿の `<!-- col width=40% -->`（ADR-0056）: 読み書きの往復、枠の置き方、効かないときの警告。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { autoSelectLayout, loadTemplate, type LayoutInfo, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { writtenShares } from "../src/engine/column-widths";
import { diagnoseDeck, parseNoticesToIssues } from "../src/engine/deck-diagnostics";
import { deleteGroupItem, moveGroupItem } from "../src/engine/group-form";
import { parseMd, parseMdReport } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { columnPercents, readColumnWidth, setArrange, setColumnWidth, widthBlock, widthColumns } from "../src/engine/slide-settings";
import { bodyPlaceholders, figureRegions } from "../src/engine/visual-placement";
import * as S from "../src/mcp/session";

const DIR = resolve(__dirname, "../public/templates/slide");
const bytesOf = (part: string) => new Uint8Array(readFileSync(resolve(DIR, readdirSync(DIR).find((f) => f.includes(part))!)));
const TABLE = "| 使用中 | 更新先 |\n|---|---|\n| 9.1 | 9.1.1 |\n| 9.0 | 9.0.2 |";
const mdOf = (cols: [string, string][], pin = "", tail = "") =>
  `# 表紙\n\n---\n\n${pin && `<!-- slide: ${pin} -->\n`}# 要点\n\n${cols.map(([w, body]) => `<!-- col${w && ` width=${w}`} -->\n${body}`).join("\n\n")}${tail}\n\n---\n\n# 次\n\n- 終わり`;
const slideOf = (...a: Parameters<typeof mdOf>) => parseMd(mdOf(...a)).slides[1];
const placed = (t: TemplateData, md: string): { layout: LayoutInfo; name: string } => {
  const deck = parseMd(md);
  const name = autoSelectLayout(deck.slides[1], 1, deck.slides.length, buildCatalog(t));
  return { layout: findSlideLayout(t, deck.slides[1], name)!, name };
};
const xs = (l: LayoutInfo, n: number) => bodyPlaceholders(l.placeholders).slice(-n).map((p) => p.style);
/** 列の幅だけを合計で割った割合。 */
const shares = (l: LayoutInfo, n: number) => { const w = xs(l, n).map((s) => s.w); const sum = w.reduce((a, b) => a + b, 0); return w.map((v) => Math.round((v / sum) * 1000) / 10); };
const widthIssues = async (t: TemplateData, md: string) => {
  const { deck, notices } = parseMdReport(md);
  return [...diagnoseDeck(deck, buildCatalog(t), t.layouts), ...parseNoticesToIssues(deck, notices)].filter((i) => i.id === "column-width-not-applied");
};

describe("読み書き", () => {
  it.each([["40%"], ['"40%"'], ["'40%'"], [" 40% "]])("width=%s を 40 と読み、40%% と書く", (w) => {
    const slide = slideOf([[w, "- 左"], ["", "- 右"]]);
    expect(slide.columnWidths).toEqual([40]);
    expect(serializeMd(parseMd(mdOf([[w, "- 左"], ["", "- 右"]])))).toContain("<!-- col width=40% -->\n- 左");
  });

  it.each([
    ["左だけ", [["40%", "- 左"], ["", "- 右"]], [40]],
    ["右だけ", [["", "- 左"], ["30.5%", "- 右"]], [null, 30.5]],
    ["3 列", [["50%", "- a"], ["", "- b"], ["20%", "- c"]], [50, null, 20]],
    ["文と表", [["40%", "- 左"], ["", TABLE]], [40]],
    ["空の最後の列", [["40%", "- 左"], ["60%", ""]], [40, 60]],
  ] as [string, [string, string][], (number | null)[]][])("往復しても変わらない: %s", (_, cols, want) => {
    const deck = parseMd(mdOf(cols));
    expect(deck.slides[1].columnWidths).toEqual(want);
    const md = serializeMd(deck);
    expect(parseMd(md).slides[1].columnWidths).toEqual(want);
    expect(serializeMd(parseMd(md))).toBe(md);
  });

  it("幅を書かないスライドには項目を足さず、書き出しも変わらない", () => {
    const slide = slideOf([["", "- 左"], ["", "- 右"]]);
    expect("columnWidths" in slide).toBe(false);
    expect(serializeMd(parseMd(mdOf([["", "- 左"], ["", "- 右"]])))).toContain("<!-- col -->\n- 左");
  });

  it.each(["5%", "95%", "40", "広め", "40px"])("読めない幅 %s は警告し、列の中身は残す", async (w) => {
    const t = await loadTemplate(bytesOf("技術報告"));
    const md = mdOf([[w, "- 左"], ["", "- 右"]]);
    expect(slideOf([[w, "- 左"], ["", "- 右"]]).placeholders.map((p) => p.idx)).toEqual(expect.arrayContaining(["1", "2"]));
    const issues = await widthIssues(t, md);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ slideIndex: 1, level: "warn" });
  });
});

it("割合: 書いていない列は残りを等しく分け、合計が 100% でなければ比として扱う", () => {
  expect(writtenShares([40, null])).toEqual([0.4, 0.6]);
  expect(writtenShares([50, null, null])).toEqual([0.5, 0.25, 0.25]);
  expect(writtenShares([30, 30])).toEqual([0.5, 0.5]);
  const over = writtenShares([80, 80, null]);
  expect(over.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
  expect(over.every((s) => s > 0.1)).toBe(true);
});

describe.each(["技術報告", "セールスピッチ", "マーケ", "マガジン", "配布資料"])("置き方 %s", (name) => {
  it.each([
    ["文と文", [["30%", "- 左"], ["", "- 右"]], [30, 70]],
    ["文と表（見出しなし）", [["30%", "- 左"], ["", TABLE]], [30, 70]],
    ["表と文", [["65%", TABLE], ["", "- 右"]], [65, 35]],
    ["表と表", [["40%", `### A\n\n${TABLE}`], ["60%", `### B\n\n${TABLE}`]], [40, 60]],
    ["3 列", [["50%", "- a"], ["", "- b"], ["", "- c"]], [50, 25, 25]],
  ] as [string, [string, string][], number[]][])("書いた割合どおりに並ぶ: %s", async (_, cols, want) => {
    const t = await loadTemplate(bytesOf(name));
    const { layout } = placed(t, mdOf(cols));
    shares(layout, cols.length).forEach((s, i) => expect(s).toBeCloseTo(want[i], 0));
    expect(await widthIssues(t, mdOf(cols))).toEqual([]);
  });

  it("結論の行があっても、列だけが割合どおりになる", async () => {
    const t = await loadTemplate(bytesOf(name));
    const { layout } = placed(t, mdOf([["30%", "- 左"], ["", "- 右"]], "", "\n\nTakeaway: 左より右が多い"));
    expect(shares(layout, 2)).toEqual([30, 70]);
  });
});

it("表は、書いた幅の枠に入る", async () => {
  const t = await loadTemplate(bytesOf("技術報告"));
  const md = mdOf([["30%", "- 左"], ["", TABLE]]);
  const { layout } = placed(t, md);
  const [table] = figureRegions(parseMd(md).slides[1], layout.placeholders);
  expect(table.ph!.style.w).toBeCloseTo(xs(layout, 2)[1].w, 5);
});

describe("本文の枠が 1 つしかないテンプレート", () => {
  const load = () => loadTemplate(new Uint8Array(readFileSync(resolve(__dirname, "fixtures/templates/Dirty_Legacy43_TemplateOnly.pptx"))));
  it.each([["文と文", "- 左", "- 右"], ["文と表", "- 左", TABLE], ["表と文", TABLE, "- 右"], ["表と表", TABLE, TABLE]])("書いた割合で横に並べる: %s", async (_, a, b) => {
    const t = await load();
    const md = mdOf([["30%", a], ["", b]]);
    const { layout } = placed(t, md);
    expect(bodyPlaceholders(layout.placeholders)).toHaveLength(2);
    expect(shares(layout, 2)).toEqual([30, 70]);
    expect(await widthIssues(t, md)).toEqual([]);
    const regions = figureRegions(parseMd(md).slides[1], layout.placeholders);
    const boxes = xs(layout, 2);
    [a, b].filter((c) => c === TABLE).forEach((_, i) => expect(boxes.map((s) => s.x)).toContain(regions[i].ph!.style.x));
  });
});

it("列ごとにカードを敷いたレイアウトでは等幅のまま、warn を出す", async () => {
  const t = await loadTemplate(bytesOf("Executive"));
  const md = mdOf([["30%", "- 左"], ["", "- 右"]], "Column.2Body.Equal");
  expect(shares(placed(t, md).layout, 2)).toEqual([50, 50]);
  const issues = await widthIssues(t, md);
  expect(issues).toHaveLength(1);
  expect(issues[0]).toMatchObject({ slideIndex: 1, level: "warn" });
  expect(issues[0].message).toContain("カード");
});

it("PPTX に書く枠は、プレビューが読む枠と同じ（R8）", async () => {
  const md = mdOf([["30%", "- 左"], ["", "- 右"]]);
  const { layout } = placed(await loadTemplate(bytesOf("技術報告")), md);
  const s = S.createSession(null);
  await S.newProject(s, bytesOf("技術報告"), md);
  const xml = await (await JSZip.loadAsync((await S.exportPptxBytes(s)).bytes)).file("ppt/slides/slide2.xml")!.async("string");
  const written = [...xml.matchAll(/<a:off x="(\d+)" y="\d+"\/>\s*<a:ext cx="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
  for (const c of xs(layout, 2)) expect(written).toContainEqual([Math.round(c.x * 914400), Math.round(c.w * 914400)]);
});

describe("フォームの操作", () => {
  const two = () => slideOf([["40%", "- 左"], ["", "- 右"]]);
  it("幅を入れる・消すと、その列の行だけが変わる", () => {
    const plain = slideOf([["", "- 左"], ["", "- 右"]]);
    expect(widthColumns(plain)).toBe(2);
    expect(setColumnWidth(plain, 2, 30).columnWidths).toEqual([null, 30]);
    expect(setColumnWidth(two(), 1, null)).toEqual(plain);
    expect(columnPercents(plain)).toBeUndefined();
    expect(columnPercents(two())).toEqual([40, 60]);
  });
  it("入力の読み方", () => {
    expect(["40", "４０％", " 40 % ", "33.3", "", "9", "91", "x"].map(readColumnWidth)).toEqual([40, 40, 40, 33.3, null, undefined, undefined, undefined]);
  });
  it("列の入れ替え・削除に幅がついていく", () => {
    const three = slideOf([["50%", "- a"], ["", "- b"], ["20%", "- c"]]);
    expect(moveGroupItem(three, 1, 1).columnWidths).toEqual([null, 50, 20]);
    expect(deleteGroupItem(three, 1).columnWidths).toEqual([null, 20]);
    expect("columnWidths" in deleteGroupItem(two(), 1)).toBe(false);
  });
  it("「並べ方」を選ぶと幅は外れ、組のスライドには幅の欄が無い", () => {
    expect("columnWidths" in setArrange(slideOf([["40%", "- 左"], ["", TABLE]]), "stack")).toBe(false);
    expect(widthColumns(parseMd("# T\n\n<!-- card -->\n### A\n- 1\n\n<!-- card -->\n### B\n- 2").slides[0])).toBe(0);
    expect(widthColumns(parseMd("# T\n\n- 本文").slides[0])).toBe(0);
  });
  it("動かせないレイアウトは、幅を書く前から理由が分かる", async () => {
    const plain = slideOf([["", "- 左"], ["", "- 右"]], "Column.2Body.Equal");
    for (const [name, want] of [["Executive", "decorated"], ["技術報告", undefined]] as const) {
      const t = await loadTemplate(bytesOf(name));
      expect(widthBlock(plain, { slideIndex: 1, totalSlides: 3, catalog: buildCatalog(t), layouts: t.layouts })).toBe(want);
    }
  });
});
