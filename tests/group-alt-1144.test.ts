/**
 * group-alt-1144.test.ts — #1144: カード・見出しのアイコン・赤い印のまとまりにも、代替テキストか「装飾用」の印があること。
 * #1141: 書き出す文字が Open XML の下限（1pt）を下回らず、読めない大きさは指摘に出ること。
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { JSDOM } from "jsdom";
import JSZip from "jszip";
import { parseMd } from "../src/engine/md-parser";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { generatePptx } from "../src/engine/placeholder-filler";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { cardAlt, figureNamer, nameGroups } from "../src/engine/figure-alt";

const ROOT = resolve(__dirname, "..");
const load = (key: string) => {
  const dir = resolve(ROOT, "public/templates/slide");
  return loadTemplate(readFileSync(resolve(dir, readdirSync(dir).find((f) => f.includes(key))!)));
};
let pitch: TemplateData;
let executive: TemplateData;
beforeAll(async () => { [pitch, executive] = await Promise.all([load("Pitch"), load("Executive")]); });

const sample = (f: string) => readFileSync(resolve(ROOT, "samples", f), "utf8");
async function slidesOf(md: string, tpl: TemplateData, charts: "shapes" | "native" = "shapes"): Promise<Document[]> {
  const deck = parseMd(md);
  const zip = await JSZip.loadAsync(await generatePptx(deck, tpl, async () => new Uint8Array([1]), { charts }));
  return Promise.all(deck.slides.map(async (_, i) => new JSDOM(await zip.file(`ppt/slides/slide${i + 1}.xml`)!.async("string"), { contentType: "text/xml" }).window.document));
}
const groupsOf = (doc: Document) => [...doc.getElementsByTagName("p:spTree")[0].children].filter((e) => e.tagName === "p:grpSp").map((e) => {
  const c = e.getElementsByTagName("p:cNvPr")[0];
  return { name: c.getAttribute("name")!, descr: c.getAttribute("descr"), decorative: c.getElementsByTagName("adec:decorative")[0]?.getAttribute("val") === "1" };
});

describe("#1144 まとまりの代替テキスト", () => {
  it.each(["full/full-01-tech-report.md", "full/full-04-pitch.md", "full/full-06-campaign.md", "manuscript-05-sales-pitch.md"])("%s: 一番外側のまとまりすべてに、説明か「装飾用」の印がある", async (f) => {
    const groups = (await slidesOf(sample(f), pitch)).flatMap(groupsOf);
    expect(groups.length).toBeGreaterThan(0);
    expect(groups.filter((g) => !g.descr && !g.decorative)).toEqual([]);
    expect(groups.filter((g) => g.descr && g.decorative)).toEqual([]);
    expect(groups.filter((g) => /^g\d+$/.test(g.name))).toEqual([]);
  });

  it("赤い印は説明の文字を、カードは中の文字を言い、見出しのアイコンは装飾用", async () => {
    const all = (await Promise.all(["full/full-01-tech-report.md", "full/full-04-pitch.md"].map((f) => slidesOf(sample(f), pitch)))).flat().flatMap(groupsOf);
    expect(all.some((g) => /^赤[丸枠] \d+$/.test(g.name) && g.descr!.endsWith("。混雑をここで吸収"))).toBe(true);
    expect(all.some((g) => g.name.startsWith("カード ") && g.descr!.startsWith("カード。移行が時間内に終わらない、") && !g.descr!.includes("。、"))).toBe(true);
    const icons = all.filter((g) => g.name.startsWith("アイコン "));
    expect(icons.length).toBeGreaterThan(0);
    for (const i of icons) expect(i).toMatchObject({ descr: null, decorative: true });
  });

  it("まとまりの外の図形と中のまとまりは変えず、文字の無い絵は「図形」と言う", () => {
    const sp = (id: number) => `<p:sp><p:cNvPr id="${id}" name="s"/></p:sp>`;
    const grp = (id: number, inner: string) => `<p:grpSp><p:cNvPr id="${id}" name="g"/>${inner}</p:grpSp>`;
    const text = `<p:sp><p:nvSpPr><p:cNvPr id="8" name="Text 1"/></p:nvSpPr><a:p><a:r><a:t>A &amp; B</a:t></a:r></a:p></p:sp>`;
    const first = (geom: string) => `<p:sp><p:nvSpPr><p:cNvPr id="7" name="Shape 0"/></p:nvSpPr>${geom}</p:sp>`;
    const out = nameGroups(sp(1) + grp(2, grp(3, sp(4))) + sp(5) + grp(6, first("<a:prstGeom/>") + text) + grp(9, first("<a:custGeom>") + text), figureNamer(), cardAlt);
    expect(out).toBe(`${sp(1)}<p:grpSp><p:cNvPr id="2" name="図形 1" descr="図形"/>${grp(3, sp(4))}</p:grpSp>${sp(5)}`
      + `<p:grpSp><p:cNvPr id="6" name="カード 1" descr="カード。A &amp; B"/>${first("<a:prstGeom/>")}${text}</p:grpSp>`
      + `<p:grpSp><p:cNvPr id="9" name="図形 2" descr="図形。A &amp; B"/>${first("<a:custGeom>")}${text}</p:grpSp>`);
  });
});

describe("#1141 1pt 未満の文字", () => {
  it.each(["shapes", "native"] as const)("置き場所の無い組織図でも、文字は 1pt 以上で書き出し、指摘に出る（charts: %s）", async (charts) => {
    const md = sample("full/full-02-handout.md");
    const sizes = (await slidesOf(md, executive, charts)).flatMap((d) => [...d.getElementsByTagName("*")]).flatMap((e) => (e.hasAttribute("sz") && /RPr$/i.test(e.localName) ? [Number(e.getAttribute("sz"))] : []));
    expect(Math.min(...sizes)).toBe(100);
    expect(diagnoseDeck(parseMd(md), buildCatalog(executive), executive.layouts).filter((i) => i.id === "diagram-node-shrink").map((i) => i.slideIndex)).toContain(9);
  });

  it("独自の並べ方を持つ図（シーケンス図など）も、読めない大きさなら指摘に出る", () => {
    const people = Array.from({ length: 14 }, (_, i) => `  - { id: p${i}, label: 担当の部署その${i} }`).join("\n");
    const calls = Array.from({ length: 13 }, (_, i) => `  - { from: p${i}, to: p${i + 1}, label: 依頼の内容 }`).join("\n");
    const md = (n: string) => `# 表紙\n\n---\n\n# 流れ\n\n- 本文\n\n\`\`\`diagram\ntype: sequence\n${n}\n\`\`\`\n`;
    const issues = (src: string) => diagnoseDeck(parseMd(src), buildCatalog(pitch), pitch.layouts).filter((i) => i.id === "diagram-node-shrink").map((i) => i.message);
    expect(issues(md(`nodes:\n${people}\nedges:\n${calls}`))).toEqual([expect.stringMatching(/^図（sequence）は枠に収めるため自動縮小され、いちばん小さい文字が約 \d\.\dpt/)]);
    expect(issues(md("nodes:\n  - { id: a, label: 甲 }\n  - { id: b, label: 乙 }\nedges:\n  - { from: a, to: b, label: 依頼 }"))).toEqual([]);
  });
});
