/**
 * multi-master-99.test.tsx — #99: 2 つ目以降のスライドマスターを読む。
 *
 * 見本は velis（実物・CC0・マスター 2 つ。2 つ目は 1 つ目の写しで、レイアウト名が全部重なる）と、その 2 つ目の
 * マスターの配色・書体・背景・本文の大きさ・枠を、1 つ目とはっきり違う値に書き換えたもの。
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { autoSelectLayout, findLayout, loadTemplate, type LayoutInfo, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { generatePptx } from "../src/engine/placeholder-filler";
import { cjkClassesForTemplate } from "../src/engine/cjk-class";
import { colorPairs } from "../src/engine/template-color-check";
import { parseMd } from "../src/engine/md-parser";

const DIR = resolve(__dirname, "fixtures/templates");
const VELIS = readFileSync(resolve(DIR, "lrk-slides-velis_CC0.pptx"));
const M2 = "ppt/slideMasters/slideMaster2.xml";
type Edit = Record<string, (xml: string) => string>;

async function edited(edits: Edit, change?: (zip: JSZip) => void): Promise<Buffer> {
  const zip = await JSZip.loadAsync(VELIS);
  for (const [f, edit] of Object.entries(edits)) {
    const before = await zip.file(f)!.async("string");
    const after = edit(before);
    expect(after, f).not.toBe(before); // the edit did hit
    zip.file(f, after);
  }
  change?.(zip);
  return zip.generateAsync({ type: "nodebuffer" });
}
/** The second master, made clearly unlike the first. */
const OWN_LOOK: Edit = {
  "ppt/theme/theme2.xml": (x) => x.replace(/<a:accent1>[\s\S]*?<\/a:accent1>/, '<a:accent1><a:srgbClr val="C00000"/></a:accent1>')
    .replace(/(<a:minorFont>\s*<a:latin typeface=")[^"]*("[^>]*>\s*<a:ea typeface=")[^"]*/, "$1Georgia$2游明朝"),
  [M2]: (x) => x.replace(/<p:bg>[\s\S]*?<\/p:bg>|(?=<p:spTree>)/, '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="EEF3E2"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>'),
};
const others = (t: TemplateData) => t.layouts.filter((l) => l.master);
/** A layout without what depends on which master is the primary one. */
const bare = (l: LayoutInfo) => ({ ...l, name: undefined, master: undefined });

let velis: TemplateData, own: TemplateData;
beforeAll(async () => {
  velis = await loadTemplate(VELIS);
  own = await loadTemplate(await edited(OWN_LOOK));
});

describe("#99 レイアウトは自分のマスターとテーマを読む", () => {
  it("2 つ目のマスターの値は、そのマスターだけを 1 つ目に置いて読んだ値と同じ", async () => {
    // slideMaster1 ⇄ 2 と theme1 ⇄ 2 の中身を入れ替えると、2 つ目のマスターが「1 つ目」として読まれる。
    const zip = await JSZip.loadAsync(await edited(OWN_LOOK));
    const swap = async (a: string, b: string) => { const [x, y] = [await zip.file(a)!.async("string"), await zip.file(b)!.async("string")]; zip.file(a, y); zip.file(b, x); };
    await swap("ppt/slideMasters/slideMaster1.xml", M2);
    await swap("ppt/slideMasters/_rels/slideMaster1.xml.rels", "ppt/slideMasters/_rels/slideMaster2.xml.rels");
    for (const f of Object.keys(zip.files).filter((p) => /slideLayouts\/_rels\//.test(p))) {
      zip.file(f, (await zip.file(f)!.async("string")).replace(/slideMaster([12])\.xml/, (_, n) => `slideMaster${3 - Number(n)}.xml`));
    }
    const swapped = await loadTemplate(await zip.generateAsync({ type: "nodebuffer" }));
    const at = (t: TemplateData, i: number) => t.layouts.find((l) => l.index === i)!;
    expect(others(own).map((l) => l.index)).toEqual(Array.from({ length: 16 }, (_, i) => i + 17));
    for (const l of others(own)) {
      expect(bare(l), l.name).toEqual(bare(at(swapped, l.index)));
      expect(l.master).toEqual(Object.fromEntries(Object.keys(l.master!).map((k) => [k, swapped[k as keyof TemplateData]])));
    }
    expect(own.themeColors.accent1).toBe("005C69"); // the template's own values stay the first master's
    expect(at(own, 17).master).toMatchObject({ masterBgColor: "EEF3E2", themeColors: { accent1: "C00000" }, themeFonts: { minorLatin: "Georgia", minorEa: "游明朝" } });
  });

  it("位置と大きさを書かない枠は、自分のマスターの枠を継ぐ（1 つ目のマスターに枠が無くても 0 にならない）", async () => {
    const noBoxes = (x: string) => x.replace(/<a:xfrm\b[^>]*>[\s\S]*?<\/a:xfrm>/g, "");
    const t = await loadTemplate(await edited({
      "ppt/slideMasters/slideMaster1.xml": noBoxes,
      "ppt/slideLayouts/slideLayout21.xml": (x) => x.replace(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?type="title"[\s\S]*?<\/p:sp>/, noBoxes),
    }));
    const title = t.layouts.find((l) => l.index === 21)!.placeholders.find((p) => p.type === "title")!;
    expect(title.style.w).toBeGreaterThan(5);
    expect(title.style.h).toBeGreaterThan(0.3);
  });

  it("slideMaster1.xml が無く番号が 2 から始まるテンプレートも読む", async () => {
    const zip = await JSZip.loadAsync(await edited(OWN_LOOK));
    for (const f of Object.keys(zip.files)) if (/slideMaster1\.xml/.test(f) || /slideLayout([1-9]|1[0-6])\.xml/.test(f)) zip.remove(f);
    zip.file("ppt/theme/theme1.xml", await zip.file("ppt/theme/theme2.xml")!.async("string"));
    const t = await loadTemplate(await zip.generateAsync({ type: "nodebuffer" }));
    expect([t.masterBgColor, t.themeColors.accent1, t.layouts.length, others(t).length]).toEqual(["EEF3E2", "C00000", 16, 0]);
  });

  it("マスターが 1 つのテンプレートには何も足さない", async () => {
    for (const f of readdirSync(DIR).filter((x) => x.endsWith(".pptx") && !x.includes("velis"))) {
      const t = await loadTemplate(readFileSync(resolve(DIR, f)));
      expect(others(t), f).toEqual([]);
      expect(buildCatalog(t).some((e) => "master" in e), f).toBe(false);
    }
  });
});

describe("#99 レイアウトの名前", () => {
  it("1 つ目のマスターの名前は変えず、2 つ目以降の重なる名前だけに番号を付ける", () => {
    expect(new Set(velis.layouts.map((l) => l.name)).size).toBe(velis.layouts.length);
    const name = (i: number) => velis.layouts.find((l) => l.index === i)!.name;
    expect([name(5), name(21)]).toEqual(["Title and Content", "Title and Content (2)"]);
    expect(findLayout(velis, "Title and Content")!.index).toBe(5); // an existing deck keeps its layout
  });
});

describe("#99 プレビューと書き出し", () => {
  const MD = "<!-- slide: Title and Content (2) -->\n# 題名です\n\n| 項目 | 値 |\n|---|---|\n| 甲 | 1 |\n";
  const card = (t: TemplateData, name: string) => renderToStaticMarkup(
    <SlideCard slide={parseMd(MD).slides[0]} slideIndex={0} totalSlides={1} layout={findLayout(t, name)} masterBgColor={t.masterBgColor}
      masterDecorations={t.masterDecorations} masterImages={t.masterImages} masterStaticTexts={t.masterStaticTexts}
      themeColors={t.themeColors} themeFonts={t.themeFonts} scale={96} exportMode />);

  it("プレビューは、そのマスターの背景・表の色・書体で描く", () => {
    const second = card(own, "Title and Content (2)"), first = card(own, "Title and Content");
    expect([/#EEF3E2/i.test(second), /#C00000/i.test(second), second.includes("Georgia")]).toEqual([true, true, true]);
    expect([/#EEF3E2/i.test(first), /#C00000/i.test(first), first.includes("Georgia")]).toEqual([false, false, false]);
  });
  it("書き出したスライドは、そのマスターのレイアウトにつながり、同じ色の表を持つ", async () => {
    const zip = await JSZip.loadAsync(await generatePptx(parseMd(MD), own));
    expect(await zip.file("ppt/slides/_rels/slide1.xml.rels")!.async("string")).toContain("slideLayout21.xml");
    const table = (await zip.file("ppt/slides/slide1.xml")!.async("string")).match(/<a:tbl>[\s\S]*<\/a:tbl>/)![0];
    expect(table).not.toContain("005C69");
    expect(/C00000|accent1/.test(table)).toBe(true);
  });
  it("埋め込む書体の種類と、文字の読みやすさの検査も、2 つ目のマスターを見る", () => {
    expect([...cjkClassesForTemplate(velis)]).toEqual(["gothic"]);
    expect([...cjkClassesForTemplate(own)].sort()).toEqual(["gothic", "mincho"]);
    const under = (name: string) => colorPairs(own).filter((p) => p.layout === name).flatMap((p) => p.under);
    expect(under("Title and Content (2)")).toContain("EEF3E2");
    expect(under("Title and Content")).not.toContain("EEF3E2");
  });
});

describe("#99 1 つの資料は同じマスターにそろえる", () => {
  const MD = "# 表紙\n\n---\n\n# 本文\n\n- あ\n- い\n\n---\n\n# 比べる\n\n:::\n左\n:::\n右\n:::\n\n---\n\n# 表\n\n| 項目 | 値 |\n|---|---|\n| 甲 | 1 |\n\n---\n\n# 図\n\n- 説明\n\n```mermaid\nflowchart LR\n A-->B\n```\n";
  const used = (t: TemplateData) => {
    const deck = parseMd(MD), catalog = buildCatalog(t);
    return deck.slides.map((s, i) => findLayout(t, autoSelectLayout(s, i, deck.slides.length, catalog))!);
  };
  it("どちらのマスターにも同じ役のレイアウトがあれば、本文ページのマスターを使う", () => {
    expect(new Set(used(velis).map((l) => l.master)).size).toBe(1);
  });
  it("表紙だけ別のマスターにあるテンプレートでは、表紙はそのマスターから取る", async () => {
    const t = await loadTemplate(await edited({}, (zip) => { // master 1 keeps its cover, master 2 the rest
      for (const f of Object.keys(zip.files)) if (/slideLayout([2-9]|1[0-9])\.xml/.test(f)) zip.remove(f);
    }));
    const [cover, ...rest] = used(t);
    expect(cover.index).toBe(1);
    expect(rest.every((l) => l.master)).toBe(true);
  });
  it("本文ページのマスターに見合うレイアウトが無ければ、内容を落とさず元の選択のまま", async () => {
    const t = await loadTemplate(await edited({ // master 1's column layout gets a third column; master 2 still has two
      "ppt/slideLayouts/slideLayout6.xml": (x) => x.replace(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?<p:ph[^>]*idx="17"[\s\S]*?<\/p:sp>/, (sp) => sp + sp.replace('idx="17"', 'idx="22"')),
    }));
    const deck = parseMd("# 表紙\n\n---\n\n<!-- slide: auto -->\n# 三つ\n\n- a\n");
    const slide = { ...deck.slides[1], placeholders: [deck.slides[1].placeholders[0], ...["1", "2", "3"].map((idx) => ({ idx, paragraphs: [{ segments: [{ text: idx }] }] }))] };
    const catalog = buildCatalog(t);
    expect(catalog.find((e) => e.name === autoSelectLayout(slide, 1, 3, catalog))!.bodyCount).toBe(3);
  });
});
