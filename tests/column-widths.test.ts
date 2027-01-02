/**
 * column-widths.test.ts — 2〜3 列の本文の幅が、中身の偏ったページだけ中身に合わせて変わる。
 * 等幅が基本で、変えても良くならないページ・動かせないレイアウトは、これまでと同じ layout のまま。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { loadTemplate, type LayoutInfo, type TemplateData } from "../src/engine/template-loader";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { contentWidths } from "../src/engine/column-widths";
import { bodyPlaceholders, figureRegions } from "../src/engine/visual-placement";
import { bodyTextFit } from "../src/engine/text-fit";
import { parseMd } from "../src/engine/md-parser";
import * as S from "../src/mcp/session";

const DIR = resolve(__dirname, "../public/templates/slide");
const file = (part: string) => readdirSync(DIR).find((f) => f.includes(part))!;
const bytesOf = (f: string) => new Uint8Array(readFileSync(resolve(DIR, f)));
const TWO = "Column.2Body.Equal", THREE = "Column.3Body.Equal";

const LONG = "### 現状と影響\n\n- 対象は、関東の3つの倉庫で使っている入出荷の管理システムである\n- 止まると、すべての荷物の受け渡しを紙の伝票で行うことになる\n- 9月上旬から処理の遅れが続き、11月19日に修正版が公開された\n- 遅れは1件あたり平均で 9.8 秒、利用者による回避策はない\n- 本社は、各倉庫に11月23日までの対応を求めている";
const TABLE = "### 更新先\n\n| 使用中 | 更新先 |\n|---|---|\n| 9.1 | 9.1.1 |\n| 9.0 | 9.0.2 |";
const SHORT = "### 期限\n\n- 10月末\n- 11月末";
const mdOf = (pin: string, ...cols: string[]) => `# 表紙\n\n---\n\n<!-- slide: ${pin} -->\n# 要点\n\n${cols.map((c) => `<!-- col -->\n${c}`).join("\n\n")}\n\n---\n\n# 次\n\n- 終わり`;
const slideOf = (pin: string, ...cols: string[]) => parseMd(mdOf(pin, ...cols)).slides[1];
/** 本文の列（図だけの枠を除く）の左端と幅。 */
const columns = (l: LayoutInfo, n: number) => bodyPlaceholders(l.placeholders).slice(0, n).map((p) => p.style);
const raw = (t: TemplateData, name: string) => t.layouts.find((l) => l.name === name)!;

describe.each(["技術報告", "セールスピッチ", "マーケ", "マガジン", "配布資料"])("%s", (name) => {
  it("長い箇条書きの横が小さな表なら、文の列を広くする。両端は動かず、列は重ならない", async () => {
    const t = await loadTemplate(bytesOf(file(name)));
    const slide = slideOf(TWO, LONG, TABLE);
    const before = columns(raw(t, TWO), 2), after = columns(findSlideLayout(t, slide, TWO)!, 2);
    expect(after[0].w).toBeGreaterThan(before[0].w + 0.5);
    expect(after[0].x).toBeCloseTo(before[0].x, 5);
    expect(after[1].x + after[1].w).toBeCloseTo(before[1].x + before[1].w, 5);
    expect(after[1].x - after[0].x - after[0].w).toBeCloseTo(before[1].x - before[0].x - before[0].w, 5);
    const text = slide.placeholders.find((p) => p.idx === "1")!.paragraphs;
    expect(bodyTextFit(text, after[0]).lines).toBeLessThan(bodyTextFit(text, before[0]).lines);
    const [table] = figureRegions(slide, findSlideLayout(t, slide, TWO)!.placeholders);
    expect(table.ph!.style.x).toBeCloseTo(after[1].x, 5);
    expect(table.ph!.style.w).toBeCloseTo(after[1].w, 5);
  });

  it("左右を入れ替えると、広くなる側も入れ替わる", async () => {
    const t = await loadTemplate(bytesOf(file(name)));
    const [a, b] = columns(findSlideLayout(t, slideOf(TWO, TABLE, LONG), TWO)!, 2);
    expect(b.w).toBeGreaterThan(a.w + 1);
  });

  it("量が同じくらいの列と、どの幅でも入らない列は、等幅のまま", async () => {
    const t = await loadTemplate(bytesOf(file(name)));
    const layout = raw(t, TWO);
    const over = Array.from({ length: 30 }, (_, i) => `- ${i} 狭い枠では折り返す長さの文章をここに書いておく`).join("\n");
    for (const cols of [[SHORT, SHORT], [LONG, LONG], [over, over], [over, SHORT]]) {
      expect(contentWidths(slideOf(TWO, ...cols), layout)).toBe(layout);
    }
  });
});

describe("3 列", () => {
  it("1 列だけが長いとき、その列を広くし、残りの 2 列も読める幅を保つ", async () => {
    const t = await loadTemplate(bytesOf(file("技術報告")));
    const before = columns(raw(t, THREE), 3), after = columns(findSlideLayout(t, slideOf(THREE, LONG, SHORT, SHORT), THREE)!, 3);
    expect(after[0].w).toBeGreaterThan(before[0].w + 0.5);
    expect(after[1].x).toBeGreaterThan(after[0].x + after[0].w);
    expect(after[2].x).toBeGreaterThan(after[1].x + after[1].w);
    expect(after[2].x + after[2].w).toBeCloseTo(before[2].x + before[2].w, 5);
    for (const s of after) expect((s.w * 72) / s.fontSize).toBeGreaterThanOrEqual(9);
  });
});

describe("動かさないもの", () => {
  it("列ごとにカードを敷いたレイアウト（Executive）", async () => {
    const t = await loadTemplate(bytesOf(file("Executive")));
    const layout = raw(t, TWO);
    expect(contentWidths(slideOf(TWO, LONG, TABLE), layout)).toBe(layout);
  });

  it("幅に差をつけてあるレイアウト、文 1 つと図 1 つ、比較", async () => {
    const t = await loadTemplate(bytesOf(file("技術報告")));
    const sub = raw(t, "Column.2Body.MainSub"), two = raw(t, TWO);
    expect(contentWidths(slideOf(TWO, TABLE, LONG), sub)).toBe(sub);
    expect(contentWidths(slideOf(TWO, LONG, TABLE.replace("### 更新先\n\n", "")), two)).toBe(two);
    const compare = parseMd(`# 比べる\n\n<!-- compare -->\n${LONG}\n\n<!-- compare -->\n${SHORT}`).slides[0];
    expect(contentWidths(compare, two)).toBe(two);
  });
});

it("PPTX に書く枠の位置と幅は、プレビューが読む layout と同じ（R8）", async () => {
  const f = file("技術報告");
  const t = await loadTemplate(bytesOf(f));
  const [a, b] = columns(findSlideLayout(t, slideOf(TWO, LONG, SHORT), TWO)!, 2);
  const s = S.createSession(null);
  await S.newProject(s, bytesOf(f), mdOf(TWO, LONG, SHORT));
  const xml = await (await JSZip.loadAsync((await S.exportPptxBytes(s)).bytes)).file("ppt/slides/slide2.xml")!.async("string");
  const written = [...xml.matchAll(/<a:off x="(\d+)" y="\d+"\/>\s*<a:ext cx="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
  for (const c of [a, b]) expect(written).toContainEqual([Math.round(c.x * 914400), Math.round(c.w * 914400)]);
  expect(a.w).toBeGreaterThan(b.w + 0.5);
});
