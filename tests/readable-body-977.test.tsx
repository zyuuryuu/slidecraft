/**
 * readable-body-977.test.tsx — #977: 同梱テンプレの本文を 16pt 以上・行間広めにし、文字の少ないスライドの本文を
 * 上下の中央寄りに置く。配布資料（公文書高密度）と社外テンプレは変えない。
 */
import React from "react";
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { baseLineFactor } from "../src/engine/list-indent";
import { bodyTextFit } from "../src/engine/text-fit";
import { placeholderFitBox } from "../src/engine/template-catalog";
import { maxBullets } from "../src/engine/distill";
import { parseMd } from "../src/engine/md-parser";
import { SlideCard } from "../src/components/SlidePreview";
import * as S from "../src/mcp/session";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const HANDOUT = FILES.filter((f) => f.includes("公文書"));
const ROOMY = FILES.filter((f) => !f.includes("公文書"));
const bytesOf = (f: string) => new Uint8Array(readFileSync(resolve(DIR, f)));
const load = (f: string) => loadTemplate(bytesOf(f));
const roomyBoxes = (t: TemplateData) => t.layouts.flatMap((l) => l.placeholders.filter((p) => baseLineFactor(p.style.levelSpacing) > 1).map((p) => ({ layout: l.name, p })));
/** 文章を読ませる主な本文の枠（注記・出典・キャプション・ラベルは除く）。 */
const MAIN = ["Content.1Body.Single/Body.Center", "Content.1Body.Single+1Notes/Body.Left", "Content.1Body.Single+1Source/Body.Center", "Content.1Body.Single+1Kicker/Body.Center",
  "Column.2Body.Equal/Body1.Left", "Column.2Body.Equal/Body2.Right", "Column.2Body.MainSub/Body1.Left", "Column.2Body.MainSub/Body2.Right",
  "Column.3Body.Equal/Body1.Left", "Column.3Body.Equal/Body2.Center", "Column.3Body.Equal/Body3.Right",
  "Compare.2Option.Versus/OptionContent1.Left", "Compare.2Option.Versus/OptionContent2.Right", "Summary.1Agenda.Single/AgendaItems.Right"];

const slideOf = (body: string) => parseMd(`# 表紙\n\n---\n\n# 要点\n\n${body}\n\n---\n\n# 次\n\n- 終わり`).slides[1];
const THREE = "- 一つ目の要点\n- 二つ目の要点\n- 三つ目の要点";
const box = (t: TemplateData, body: string, layout: string, ph: string) => {
  const slide = slideOf(body);
  return findSlideLayout(t, slide, layout)!.placeholders.find((p) => p.name === ph)!;
};
const raw = (t: TemplateData, layout: string, ph: string) => t.layouts.find((l) => l.name === layout)!.placeholders.find((p) => p.name === ph)!;

it("対象は 5 本、対象外は配布資料の 1 本", () => {
  expect(ROOMY).toHaveLength(5);
  expect(HANDOUT).toHaveLength(1);
});

describe.each(ROOMY)("%s", (file) => {
  it("本文の枠は 16pt 以上で、行間 115%", async () => {
    const t = await load(file);
    const boxes = roomyBoxes(t);
    const names = new Set(boxes.map(({ layout, p }) => `${layout}/${p.name}`));
    const has = new Set(t.layouts.map((l) => l.name));
    expect(MAIN.filter((m) => has.has(m.split("/")[0]) && !names.has(m))).toEqual([]);
    expect(boxes.filter(({ p }) => p.style.fontSize < 16).map(({ layout, p }) => `${layout}/${p.name} ${p.style.fontSize}pt`)).toEqual([]);
    expect(new Set(boxes.map(({ p }) => baseLineFactor(p.style.levelSpacing)))).toEqual(new Set([1.15]));
  });

  it("プレビューは PPTX と同じ行間・段落の間で描き、容量も同じ行間で数える（R8）", async () => {
    const t = await load(file);
    const style = raw(t, "Content.1Body.Single", "Body.Center").style;
    const { fontSize: pt, h, w, levelSpacing } = style;
    // 枠がほぼ埋まる行数＝テンプレの間隔そのまま（項目の少ないスライドで広げる間隔は sparse-slides-977）。
    const slide = slideOf(Array.from({ length: maxBullets({ ...placeholderFitBox(style), style }) }, (_, i) => (i === 1 ? "- 二つ目" : "- 項目")).join("\n"));
    const html = renderToStaticMarkup(<SlideCard slide={slide} slideIndex={0} totalSlides={1} layout={findSlideLayout(t, slide, "Content.1Body.Single")} scale={72} exportMode />);
    const gap = Number(html.match(/line-height:1\.49\d*;margin-top:([\d.]+)px[^>]*>(?:(?!<\/div>).)*二つ目/)?.[1]);
    expect(gap).toBeCloseTo(0.5 * pt * 1.2, 5);
    const lines = placeholderFitBox({ w, h, fontSize: pt, levelSpacing }).maxLines;
    expect(lines).toBe(Math.floor(((h - 0.2) * 72) / (pt * 1.2 * 1.15)));
    expect(lines).toBe(Math.floor(bodyTextFit(slide.placeholders.find((p) => p.idx === "1")!.paragraphs, { w, h, fontSize: pt, levelSpacing }).maxLines));
  });

  it("本文が少ないスライドは下げ、下端は変えない。書き出した PPTX の枠も同じ位置", async () => {
    const t = await load(file);
    const from = raw(t, "Content.1Body.Single", "Body.Center").style;
    const to = box(t, THREE, "Content.1Body.Single", "Body.Center");
    // 続けて見たときに本文の始まる高さがそろうよう、下げるのは余りの 12% だけ（以前は 40%）。
    expect(to.style.y).toBeGreaterThan(from.y + 0.1);
    expect(to.style.y).toBeLessThan(from.y + 0.5);
    expect(to.style.y + to.style.h).toBeCloseTo(from.y + from.h, 6);
    const s = S.createSession(null);
    await S.newProject(s, bytesOf(file), `# 表紙\n\n---\n\n<!-- slide: Content.1Body.Single -->\n# 要点\n\n${THREE}\n\n---\n\n# 次\n\n- 終わり`);
    const xml = await (await JSZip.loadAsync((await S.exportPptxBytes(s)).bytes)).file("ppt/slides/slide2.xml")!.async("string");
    const sp = xml.match(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?name="Body\.Center"[\s\S]*?<\/p:sp>/)![0];
    expect(Number(sp.match(/<a:off x="\d+" y="(\d+)"/)![1]) / 914400).toBeCloseTo(to.style.y, 4);
  });

  it("列は行数が違っても頭がそろう", async () => {
    const t = await load(file);
    const md = `<!-- col -->\n- 一つ\n\n<!-- col -->\n${THREE}`;
    const [a, b] = ["Body1.Left", "Body2.Right"].map((n) => box(t, md, "Column.2Body.Equal", n).style.y);
    expect(a).toBeCloseTo(b, 6);
    // カードに載る Executive は、カードの上端から読ませるので下げない。
    const top = raw(t, "Column.2Body.Equal", "Body1.Left").style.y;
    if (file.includes("Executive")) expect(a).toBe(top);
    else expect(a).toBeGreaterThan(top + 0.1);
  });

  it("表・コードのあるスライドと、枠がほぼ埋まったスライドの本文は下げない", async () => {
    const t = await load(file);
    const layout = t.layouts.find((l) => l.name === "Column.2Body.Equal")!;
    // 表の列は広げる（body-figure-split）。上下の位置と高さはそのまま。
    const beside = findSlideLayout(t, slideOf(`${THREE}\n\n| A | B |\n|---|---|\n| 1 | 2 |`), layout.name)!;
    const vertical = (l: typeof layout) => l.placeholders.map((p) => [p.name, p.style.y, p.style.h]);
    expect(vertical(beside)).toEqual(vertical(layout));
    const one = t.layouts.find((l) => l.name === "Content.1Body.Single")!;
    expect(findSlideLayout(t, slideOf("```\nlog\n```"), one.name)).toBe(one);
    const { style } = raw(t, one.name, "Body.Center");
    const n = maxBullets({ ...placeholderFitBox(style), style });
    expect(findSlideLayout(t, slideOf(Array.from({ length: n }, () => "- 項目").join("\n")), one.name)).toBe(one);
  });
});

it("コードの行は広げない（PPTX の段落に 100%・あき 0 を明示する）", async () => {
  const s = S.createSession(null);
  await S.newProject(s, bytesOf(ROOMY.find((f) => f.includes("技術報告"))!), "# 表紙\n\n---\n\n# ログ\n\n```\na\nb\n```\n\n---\n\n# 次\n\n- 終わり");
  const xml = await (await JSZip.loadAsync((await S.exportPptxBytes(s)).bytes)).file("ppt/slides/slide2.xml")!.async("string");
  expect(xml.match(/<a:lnSpc><a:spcPct val="100000"\/><\/a:lnSpc><a:spcBef><a:spcPts val="0"\/><\/a:spcBef><a:buNone\/>/g)).toHaveLength(2);
});

describe("対象外は変わらない", () => {
  it("配布資料は 12pt・行間 100% のまま、本文も動かさない", async () => {
    const t = await load(HANDOUT[0]);
    expect(roomyBoxes(t)).toEqual([]);
    expect(raw(t, "Content.1Body.Single", "Body.Center").style.fontSize).toBe(12);
    const layout = t.layouts.find((l) => l.name === "Content.1Body.Single")!;
    expect(findSlideLayout(t, slideOf(THREE), layout.name)).toBe(layout);
  });

  it("SlideCraft 以外が作ったテンプレの行間は読まない（枚数も見た目も従来どおり）", async () => {
    const zip = await JSZip.loadAsync(bytesOf(ROOMY[0]));
    const core = await zip.file("docProps/core.xml")!.async("string");
    zip.file("docProps/core.xml", core.replace("SlideCraft</dc:creator>", "ACME</dc:creator>"));
    const t = await loadTemplate(await zip.generateAsync({ type: "uint8array" }));
    expect(roomyBoxes(t)).toEqual([]);
    const layout = t.layouts.find((l) => l.name === "Content.1Body.Single")!;
    expect(findSlideLayout(t, slideOf(THREE), layout.name)).toBe(layout);
  });
});
