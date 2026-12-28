/**
 * header-label-1106.test.ts — #1106: a company template's one-line label above the content (部署名 …) is no body region, so a
 * page with one body takes "title + content", not a closing page whose only box is 0.9in high.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { headerLabelOf } from "../src/engine/header-label";
import { parseMd } from "../src/engine/md-parser";
import { bindContentByRole, unboundContent } from "../src/engine/placeholder-binding";
import { buildCatalog, isContentBody, nameKeywordRole, pickLayout } from "../src/engine/template-catalog";
import { autoSelectLayout, findLayout, loadTemplate, type PlaceholderInfo, type TemplateData } from "../src/engine/template-loader";
import { bodyPlaceholders } from "../src/engine/visual-placement";

const DIR = resolve(__dirname, "../public/templates/slide");
const FIXTURE = resolve(__dirname, "fixtures/templates/Dirty_Legacy43_TemplateOnly.pptx");

const box = (idx: string, name: string, type: string, x: number, y: number, w: number, h: number, pt: number) => {
  const e = (n: number) => Math.round(n * 914400);
  return `<p:sp><p:nvSpPr><p:cNvPr id="${Number(idx) + 2}" name="${name}"/><p:cNvSpPr/><p:nvPr><p:ph${type ? ` type="${type}"` : ""}${idx === "0" ? "" : ` idx="${idx}"`}/></p:nvPr></p:nvSpPr>`
    + `<p:spPr><a:xfrm><a:off x="${e(x)}" y="${e(y)}"/><a:ext cx="${e(w)}" cy="${e(h)}"/></a:xfrm></p:spPr>`
    + `<p:txBody><a:bodyPr/><a:lstStyle><a:lvl1pPr><a:defRPr sz="${pt * 100}"/></a:lvl1pPr></a:lstStyle><a:p><a:r><a:rPr lang="ja-JP"/><a:t>テキスト</a:t></a:r></a:p></p:txBody></p:sp>`;
};
const TITLE = box("0", "タイトル 1", "title", 0.5, 0.6, 9, 0.6, 24);
const LABEL = box("13", "部署名 4", "body", 2, 0.2, 4.5, 0.3, 14);

const CLOSING = ["クロージング", TITLE + box("1", "テキスト 2", "body", 0.5, 3, 9, 0.9, 18)];
const CONTENT = ["タイトルとコンテンツ", TITLE + LABEL + box("1", "コンテンツ 2", "", 0.5, 1.6, 9, 5, 18)];
const TWO = ["2 つの本文", TITLE + LABEL + box("1", "コンテンツ 2", "", 0.5, 1.6, 4.3, 5, 18) + box("2", "コンテンツ 3", "", 5.2, 1.6, 4.3, 5, 18)];

/** The two pages after the cover of a small third-party master, rewritten. */
async function master(...pages: string[][]): Promise<TemplateData> {
  const zip = await JSZip.loadAsync(readFileSync(FIXTURE));
  const files = Object.keys(zip.files).filter((p) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(p)).sort();
  for (const [i, [name, shapes]] of pages.entries()) {
    const xml = await zip.file(files[i + 1])!.async("string");
    zip.file(files[i + 1], xml.replace(/<p:cSld name="[^"]*"/, `<p:cSld name="${name}"`).replace(/(<\/p:grpSpPr>|<p:grpSpPr\/>)[\s\S]*<\/p:spTree>/, `$1${shapes}</p:spTree>`));
  }
  return loadTemplate(await zip.generateAsync({ type: "uint8array" }));
}

describe("#1106 the one-line label above the content", () => {
  let t: TemplateData;
  beforeAll(async () => { t = await master(CLOSING, CONTENT); });
  const slideOf = (body: string) => parseMd(`# 表紙\n\n---\n\n# 題名\n\n${body}\n\n---\n\n# 次\n\n- 終`).slides[1];
  const pick = (body: string) => autoSelectLayout(slideOf(body), 1, 3, buildCatalog(t));

  it("is not counted as a body, for the catalog and for figures alike", () => {
    const layout = findLayout(t, "タイトルとコンテンツ")!;
    expect(layout.placeholders.find((p) => p.idx === "13")!.headerLabel).toBe(true);
    expect(buildCatalog(t).find((e) => e.name === layout.name)!.bodyCount).toBe(1);
    expect(bodyPlaceholders(layout.placeholders).map((p) => p.idx)).toEqual(["1"]);
  });

  it.each([
    ["bullets", "- 一つ目\n- 二つ目"],
    ["a diagram", "```diagram\nnodes:\n  - id: a\n    label: A\n```"],
    ["a table", "| a | b |\n|---|---|\n| 1 | 2 |"],
  ])("%s alone takes the large body, not the closing page", (_, body) => {
    expect(pick(body)).toBe("タイトルとコンテンツ");
  });

  it("does not receive a column that has no box: it is reported instead of being written over the title", async () => {
    const slide = slideOf(["甲", "乙", "丙"].map((h) => `<!-- col -->\n### ${h}\n- 説明`).join("\n\n"));
    const phs = findLayout(await master(CLOSING, TWO), "2 つの本文")!.placeholders;
    expect([...bindContentByRole(slide, phs).keys()]).not.toContain("13");
    expect(unboundContent(slide, phs).map((u) => u.content.idx)).toEqual(["3"]);
  });
});

describe("#1194 a layout with no title box is no body page", () => {
  const HEADING = ["内容页_2", box("10", "文本占位符 4", "body", 0.4, 0.4, 4.4, 0.8, 20)];
  const slide = parseMd("# 表紙\n\n---\n\n# 題名\n\n- 一\n- 二\n\n---\n\n# 次\n\n- 終").slides[1];
  it("the page takes title + content, though the untitled one comes first", async () => {
    const t = await master(HEADING, ["标题和内容", TITLE + box("1", "内容占位符 2", "", 0.5, 1.6, 9, 5, 18)]);
    const picked = findLayout(t, autoSelectLayout(slide, 1, 3, buildCatalog(t)))!;
    expect(picked.placeholders.some((p) => p.type === "title")).toBe(true);
    expect(picked.name).not.toBe("内容页_2");
    expect(unboundContent(slide, picked.placeholders)).toEqual([]);
  });
  it("without a titled one, the untitled layout still serves", () => {
    const entry = (name: string) => ({ ...buildCatalog(untitled)[1], name, role: "content" as const, hasTitle: false });
    expect(pickLayout([entry("A"), entry("B 本文")], "content", 1)?.name).toBe("B 本文");
  });
  it.each([
    ["标题幻灯片", "title"], ["节标题", "section"], ["末尾幻灯片", "closing"], ["标题和内容", "other"], // Office's Chinese names
    ["1_Title Slide 2", "title"], ["Section_Solid_Lilac", "section"], // a copied layout, words joined by _
  ])("the name %s says %s", (name, role) => expect(nameKeywordRole(name)).toBe(role));
  let untitled: TemplateData;
  beforeAll(async () => { untitled = await master(HEADING, HEADING); });
});

describe("#1106 headerLabelOf leaves the other thin boxes alone", () => {
  const ph = (idx: string, y: number, h: number, w = 5, x = 0.5, name = `Text ${idx}`): PlaceholderInfo =>
    ({ idx, type: "body", name, shapeXml: "", style: { x, y, w, h, fontSize: 18 } }) as unknown as PlaceholderInfo;
  const big = ph("1", 1.8, 5);
  it("finds the label", () => expect(headerLabelOf([big, ph("13", 0.3, 0.3)])?.idx).toBe("13"));
  it("not the two headings of a comparison", () => expect(headerLabelOf([big, ph("13", 1, 0.4), ph("14", 1, 0.4, 5, 6)])).toBeUndefined());
  it("not a line under the content", () => expect(headerLabelOf([big, ph("13", 6.9, 0.3)])).toBeUndefined());
  it("not the first box, where the text goes", () => expect(headerLabelOf([ph("0", 0.3, 0.3), big])).toBeUndefined());
  it("not a Kicker box, nor one whose content box is not much larger", () => {
    expect(headerLabelOf([big, ph("13", 0.3, 0.3, 5, 0.5, "Kicker.Top")])).toBeUndefined();
    expect(headerLabelOf([ph("1", 1, 0.8), ph("13", 0.3, 0.3)])).toBeUndefined();
  });
});

describe("#1106 the bundled templates have no such label", () => {
  it.each(readdirSync(DIR).filter((f) => f.endsWith(".pptx")))("%s", async (f) => {
    const t = await loadTemplate(new Uint8Array(readFileSync(resolve(DIR, f))));
    for (const l of t.layouts) expect(l.placeholders.filter((p) => p.headerLabel && isContentBody(p))).toEqual([]);
    expect(t.layouts.flatMap((l) => l.placeholders).some((p) => p.headerLabel)).toBe(false);
  });
});
