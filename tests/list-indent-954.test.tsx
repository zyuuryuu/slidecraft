/**
 * list-indent-954.test.tsx — #954: 箇条書きがプレビューでは収まるのに PPTX ではみ出す。
 *
 * 字下げ（marL / indent）と段落の間隔（spcBef / spcAft）を、プレビュー・書き出し・溢れの見積もり・分割が
 * 同じ値（list-indent.ts）で扱うことを固定する。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { parseMd } from "../src/engine/md-parser";
import { paragraphToOoxml } from "../src/engine/md-to-ooxml";
import { boxFit, contentBodyBox, distillDeck, maxBullets } from "../src/engine/distill";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { gapAbovePt, indentAttrs, paragraphIndent, parseLevelSpacing } from "../src/engine/list-indent";
import type { Paragraph } from "../src/engine/slide-schema";

const DIR = resolve(__dirname, "../public/templates/slide");
const TEMPLATES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const load = (f: string) => loadTemplate(readFileSync(resolve(DIR, f)));
const bullet = (text: string, level?: number): Paragraph => ({ bullet: true, segments: [{ text }], ...(level ? { level } : {}) });
const plain = (text: string): Paragraph => ({ segments: [{ text }] });

const OFFICE = parseLevelSpacing(
  `<a:lvl1pPr marL="342900" indent="-342900"><a:spcBef><a:spcPct val="20000"/></a:spcBef></a:lvl1pPr>` +
  `<a:lvl2pPr marL="742950" indent="-285750"><a:spcBef><a:spcPts val="500"/></a:spcBef><a:spcAft><a:spcPts val="200"/></a:spcAft></a:lvl2pPr>`,
);
const SILENT = parseLevelSpacing(`<a:lvl1pPr algn="l"><a:spcBef><a:spcPts val="600"/></a:spcBef></a:lvl1pPr>`);

describe("字下げと間隔の読み取り", () => {
  it("テンプレが書いた値を使い、枠の lstStyle は master より優先する", () => {
    expect(paragraphIndent(bullet("a"), OFFICE)).toEqual({ marL: 27, indent: -27 });
    expect(paragraphIndent(bullet("a", 1), OFFICE)).toEqual({ marL: 58.5, indent: -22.5 });
    const own = parseLevelSpacing(`<a:lvl1pPr marL="0" indent="0"/>`, OFFICE);
    expect(paragraphIndent(bullet("a"), own)).toEqual({ marL: 0, indent: 0 });
    expect(own[0].before).toEqual({ lines: 0.2 }); // 書いていない値は継承
  });

  it("書いていない段は既定の吊り下げ、記号の無い段落は字下げなし", () => {
    expect(paragraphIndent(bullet("a"), SILENT)).toEqual({ marL: 27, indent: -27 });
    expect(paragraphIndent(plain("a"), OFFICE)).toEqual({ marL: 0, indent: 0 });
  });

  it("枠の先頭の段落には間隔を足さず、2 つ目からは前の spcAft ＋ 自分の spcBef", () => {
    const ps = [bullet("a", 1), bullet("b"), bullet("c", 1)];
    expect(gapAbovePt(ps, 0, OFFICE, 20)).toBe(0);
    expect(gapAbovePt(ps, 1, OFFICE, 20)).toBeCloseTo(2 + 0.2 * 20 * 1.2, 6);
    expect(gapAbovePt(ps, 2, OFFICE, 20)).toBe(5);
  });
});

describe("書き出し: テンプレに無いぶんだけ段落に書く", () => {
  it("字下げを書かないテンプレでは箇条書きに明示し、書いてあるテンプレでは継承に任せる", () => {
    expect(indentAttrs(bullet("a"), SILENT)).toBe(` marL="342900" indent="-342900"`);
    expect(indentAttrs(bullet("a"), OFFICE)).toBe("");
    expect(paragraphToOoxml(bullet("a"), undefined, undefined, OFFICE)).toBe("<a:p><a:r><a:t>a</a:t></a:r></a:p>");
  });

  it("記号の無い段落は、master に字下げがあるときだけ 0 に戻す（2 行目がずれない）", () => {
    expect(indentAttrs(plain("a"), OFFICE)).toBe(` marL="0" indent="0"`);
    expect(indentAttrs(plain("a"), SILENT)).toBe("");
  });
});

describe.each(TEMPLATES)("%s", (file) => {
  const html = (tpl: TemplateData, md: string) => {
    const layout = tpl.layouts.find((l) => l.name === "Content.1Body.Single")!;
    return renderToStaticMarkup(<SlideCard slide={parseMd(md).slides[0]} slideIndex={0} totalSlides={1} layout={layout} scale={72} exportMode />);
  };

  // #977: 行間 115%・段落の前のあき 1 行の 50%（配布資料も 14pt にしたとき同じ組みにそろえた）。
  it("プレビューの箇条書きは PPTX と同じ字下げ（27pt）と間隔（1 行の半分）で描く", async () => {
    const tpl = await load(file);
    const pt = tpl.layouts.find((l) => l.name === "Content.1Body.Single")!.placeholders.find((p) => p.name === "Body.Center")!.style.fontSize;
    const out = html(tpl, "# 見出し\n\n- 一つ目\n- 二つ目");
    const line = `line-height:${1.3 * 1.15}`;
    const gap = 0.5 * pt * 1.2;
    const style = (...parts: string[]) => `<div style="${parts.filter(Boolean).join(";")}">`;
    const indent = "padding-left:27px;text-indent:-27px";
    expect(out).toContain(`${style(line, indent)}<span`);
    expect(out.split("二つ目")[0]).toContain(`${style(line, `margin-top:${gap}px`, indent)}<span`);
  });

  it("1 行の箇条書きを maxBullets 個入れても警告は出ず、段組にしても下限の大きさにしても入らない数で body-overflow が出て、分割を頼むと消える", async () => {
    const tpl = await load(file);
    const catalog = buildCatalog(tpl);
    const n = maxBullets(contentBodyBox(catalog)!);
    const deck = (count: number) => parseMd(`# 表紙\n\n---\n\n# 要点\n\n${Array.from({ length: count }, (_, i) => `- 項目${i + 1}`).join("\n")}\n\n---\n\n# 次\n\n- 終わり`);
    const ids = (d: ReturnType<typeof deck>) => diagnoseDeck(d, catalog, tpl.layouts).filter((i) => /^body.*-overflow$/.test(i.id ?? "")).map((i) => i.id);
    expect(ids(deck(n))).toEqual([]);
    // 1 枠に入る数を超えても、2 列に組む・テンプレートの次の段の大きさにすると入る間は、警告しない（body-sections）。
    let over = n + 1;
    while (over < 80 && ids(deck(over)).length === 0) over++;
    expect(ids(deck(over))).toEqual(["body-overflow"]);
    const split = distillDeck(deck(over), catalog);
    expect(split.slides.length).toBeGreaterThanOrEqual(4);
    expect(ids(split)).toEqual([]);
  });

  it("3 段組みの狭い枠で溢れる箇条書きに、溢れの警告が出る", async () => {
    const tpl = await load(file);
    const catalog = buildCatalog(tpl);
    const col = `<!-- col -->\n${Array.from({ length: 12 }, () => "- 狭い枠では二行か三行に折り返す長さの文章を書く").join("\n")}`;
    const issues = diagnoseDeck(parseMd(`# 表紙\n\n---\n\n# 三つの柱\n\n${[col, col, col].join("\n\n")}\n\n---\n\n# 次\n\n- 終わり`), catalog, tpl.layouts);
    // 1 列目が本文 1 枠の容量も超えるテンプレでは body-overflow が代表して出る（重ねて出さない・#820）
    const ids = issues.filter((i) => i.slideIndex === 1 && /^body.*-overflow$/.test(i.id ?? "")).map((i) => i.id);
    expect([["body-overflow"], ["body-box-overflow", "body-box-overflow", "body-box-overflow"]]).toContainEqual(ids);
  });

  it("英数字の多い文を、全角で数えて溢れと言わない", async () => {
    const box = contentBodyBox(buildCatalog(await load(file)))!;
    const half = bullet("a".repeat(Math.floor(box.charsPerLine * 1.3)));
    expect(boxFit([half], box).lines).toBe(1);
  });
});
