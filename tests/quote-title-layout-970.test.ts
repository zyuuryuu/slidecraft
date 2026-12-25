/**
 * quote-title-layout-970.test.ts — #970: 引用レイアウトが「題名枠（ctrTitle）＝引用文・body 1 つ＝発言者」の形だと、
 * 題名つきの `<!-- quote -->` の引用文に行き先が無く、PPTX から消えていた。社外テンプレによくある形なので、
 * 同梱テンプレの引用レイアウトの枠をその形に変えた合成テンプレで CI でも検査する。
 */
import { describe, it, expect, beforeAll } from "vitest";
import JSZip from "jszip";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { loadTemplate, autoSelectLayout, findLayout, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog, quoteTextHasBox } from "../src/engine/template-catalog";
import { unboundContent } from "../src/engine/placeholder-binding";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { generatePptx } from "../src/engine/placeholder-filler";
import { parseMd } from "../src/engine/md-parser";

const COVER = "# 表紙\n\n---\n\n";
const TAIL = "\n\n---\n\n# 次へ\n\n- 本文";
const TITLED = "<!-- quote -->\n# お客様の声\n\n「資料づくりの時間が半分になった。」\n\n— 営業部 マネージャー";
const UNTITLED = "<!-- quote -->\n「資料づくりの時間が半分になった。」\n\n— 営業部 マネージャー";
const AS_TITLE = "<!-- quote -->\n# 「資料づくりの時間が半分になった。」\n\n— 営業部 マネージャー";
const slideOf = (md: string) => parseMd(COVER + md + TAIL).slides[1];

const TPL_DIR = resolve(__dirname, "../public/templates/slide");
const FIX_DIR = resolve(__dirname, "fixtures/templates");
const pptx = (dir: string) => readdirSync(dir).filter((f) => f.endsWith(".pptx")).map((f) => resolve(dir, f));

let healthy: TemplateData; // 引用文の枠を持つ同梱テンプレ
let titleQuote: TemplateData; // 引用レイアウトが ctrTitle ＋ body idx 11 だけの合成テンプレ
let quoteName: string;

beforeAll(async () => {
  const file = readFileSync(pptx(TPL_DIR).find((p) => p.normalize("NFC").includes("Pitch"))!);
  healthy = await loadTemplate(file);
  quoteName = buildCatalog(healthy).find((e) => e.role === "quote")!.name;
  titleQuote = await loadTemplate(file);
  const layout = titleQuote.layouts.find((l) => l.name === quoteName)!;
  const box = (name: string) => layout.placeholders.find((p) => p.name === name)!;
  layout.placeholders = [
    { ...box("Quote.Center"), idx: "0", type: "ctrTitle", resolvedRole: undefined, inferredFunction: undefined, metaIdxConvention: false },
    { ...box("Attribution.Bottom"), idx: "11", type: "body", resolvedRole: undefined, inferredFunction: undefined, metaIdxConvention: false },
  ];
});
const pick = (md: string, tpl: TemplateData) => autoSelectLayout(slideOf(md), 1, 3, buildCatalog(tpl));
const issues = (md: string, tpl: TemplateData) => diagnoseDeck(parseMd(COVER + md + TAIL), buildCatalog(tpl), tpl.layouts);

describe("#970 引用文の枠が無い引用レイアウト", () => {
  it.each([["題名あり", TITLED, ["お客様の声", "資料づくり", "営業部"]], ["題名なし", UNTITLED, ["資料づくり", "営業部"]], ["引用文を題名に書く", AS_TITLE, ["資料づくり", "営業部"]]])(
    "%s: 題名・引用文・発言者がすべて PPTX に残る", async (_n, md, texts) => {
      expect(issues(md, titleQuote).filter((i) => i.id === "unbound-content")).toEqual([]);
      const picked = titleQuote.layouts.findIndex((l) => l.name === pick(md, titleQuote));
      expect(picked).toBeGreaterThanOrEqual(0);
      // 書き出しは合成した枠を zip から読まないので、レイアウトの選択と束縛（書き出しと同じ経路）で残ることを見る
      expect(unboundContent(slideOf(md), titleQuote.layouts[picked].placeholders)).toEqual([]);
      const xml = await (await JSZip.loadAsync(await generatePptx(parseMd(COVER + md + TAIL), titleQuote))).file("ppt/slides/slide2.xml")!.async("string");
      for (const t of texts) expect(xml).toContain(t);
    });
  it("引用文を題名に書いた原稿は、テンプレの引用レイアウトをそのまま使う", () => {
    expect(pick(AS_TITLE, titleQuote)).toBe(quoteName);
    expect(pick(TITLED, titleQuote)).not.toBe(quoteName);
  });
  it("代替したことを知らせ、レイアウトはあるが枠が無いと正しく書く", () => {
    const hint = issues(TITLED, titleQuote).filter((i) => i.id === "marker-layout-missing");
    expect(hint).toHaveLength(1);
    expect(hint[0].message).toContain(`「${quoteName}」には引用文の枠がない`);
    expect(hint[0].message).not.toContain("このテンプレートにありません");
    expect(issues(AS_TITLE, titleQuote).map((i) => i.id)).not.toContain("marker-layout-missing");
  });
  it("引用文の枠を持つテンプレは、これまでどおり引用レイアウト", () => {
    for (const md of [TITLED, UNTITLED]) expect(pick(md, healthy)).toBe(quoteName);
  });
  it("quoteTextHasBox は実際の束縛と一致する（R8・同梱と固定資料の全レイアウト）", async () => {
    let checked = 0;
    for (const p of [...pptx(TPL_DIR), ...pptx(FIX_DIR)]) {
      const tpl = await loadTemplate(readFileSync(p));
      for (const e of buildCatalog(tpl).filter((c) => c.role === "quote")) {
        const lost = unboundContent(slideOf(TITLED), findLayout(tpl, e.name)!.placeholders).some((u) => u.content.idx === "1");
        expect(quoteTextHasBox(e), `${p}: ${e.name}`).toBe(!lost);
        checked++;
      }
    }
    for (const [tpl, want] of [[titleQuote, false], [healthy, true]] as const) {
      expect(quoteTextHasBox(buildCatalog(tpl).find((e) => e.name === quoteName)!)).toBe(want);
    }
    expect(checked).toBeGreaterThan(0);
  });
});
