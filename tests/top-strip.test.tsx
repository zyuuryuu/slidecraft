/**
 * top-strip.test.tsx — `Sticker:`（右上の札）、`Tracker: on`（章の一覧）、出典の書き忘れの知らせ。
 */
import React from "react";
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { materializeDerivedSlides } from "../src/engine/deck-sections";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { bindContentByRole } from "../src/engine/placeholder-binding";
import { generatePptx } from "../src/engine/placeholder-filler";
import { buildCatalog } from "../src/engine/template-catalog";
import { autoSelectLayout, loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { topStrip } from "../src/engine/top-strip";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const load = (f: string) => loadTemplate(new Uint8Array(readFileSync(resolve(DIR, f))));
const MD = "# 表紙\n\n---\n\n<!-- section -->\n# 現状\n\nTracker: on\n\n---\n\n# 本文のページ\n\n- 本文\n\nSticker: 試案\n\n---\n\n<!-- section -->\n# 課題\n\n---\n\n# 次のページ\n\n- 本文\n\n---\n\n# 終わりのページ\n\n- 本文\n\nTracker: off";
const deckAt = (t: TemplateData, md = MD) => materializeDerivedSlides(parseMd(md), buildCatalog(t));
const layoutAt = (t: TemplateData, d: ReturnType<typeof deckAt>, i: number) => findSlideLayout(t, d.slides[i], autoSelectLayout(d.slides[i], i, d.slides.length, buildCatalog(t)))!;
const stripAt = (t: TemplateData, d: ReturnType<typeof deckAt>, i: number) => { const l = layoutAt(t, d, i); return topStrip(d.slides[i], l, bindContentByRole(d.slides[i], l.placeholders), t); };
const tracker = (d: ReturnType<typeof deckAt>, i: number) => d.slides[i].placeholders.find((p) => p.idx === "tracker")?.paragraphs.map((p) => (p.segments[0].bold ? `[${p.segments[0].text}]` : p.segments[0].text));

describe("章の一覧（Tracker）", () => {
  it("書いた所から後の本文ページに、今の章を強調して入る。off で止まる", async () => {
    const d = deckAt(await load(FILES[0]));
    expect(tracker(d, 2)).toEqual(["[現状]", "課題"]);
    expect(tracker(d, 4)).toEqual(["現状", "[課題]"]);
    expect(tracker(d, 5)).toEqual(["off"]);
    expect(tracker(d, 0)).toBeUndefined();
    const again = materializeDerivedSlides(d); // 2 度通しても同じ
    expect(d.slides.map((_, i) => tracker(again, i))).toEqual(d.slides.map((_, i) => tracker(d, i)));
  });
  it("書いていないデッキは同じもののまま。章が 1 つなら知らせる", () => {
    const plain = parseMd("# 表紙\n\n---\n\n# 本文\n\n- a");
    expect(materializeDerivedSlides(plain)).toBe(plain);
    const one = parseMd("# 表紙\n\n---\n\n<!-- section -->\n# 現状\n\nTracker: on\n\n---\n\n# 本文\n\n- a");
    expect(diagnoseDeck(one).filter((i) => i.id === "unbound-content").map((i) => i.message)).toEqual([expect.stringContaining("Tracker:")]);
  });
  it("原稿には 1 行しか残らず、章の一覧は書き戻さない", () => {
    const md = serializeMd(parseMd(MD));
    expect(md.match(/Tracker:/g)).toHaveLength(2);
    expect(serializeMd(parseMd(md))).toBe(md);
    expect(serializeMd(materializeDerivedSlides(parseMd(MD)))).not.toContain("Tracker: **");
  });
});

describe("右上の札（Sticker）と置き場所", () => {
  it.each(FILES)("%s: プレビューと書き出しの右上に出て、題名に重ならず、警告も出ない", async (f) => {
    const t = await load(f), d = deckAt(t), i = 2, layout = layoutAt(t, d, i);
    const strip = stripAt(t, d, i)!;
    expect(strip.source).toContain("試案");
    expect(strip.source).toContain("課題");
    expect(strip.box.y + strip.box.h).toBeLessThan(0.5);
    const zip = await JSZip.loadAsync(await generatePptx(parseMd(MD), t));
    const xml = await zip.file("ppt/slides/slide3.xml")!.async("string");
    expect(xml).toMatch(/<a:t>試案<\/a:t>/);
    const ids = [...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    const html = renderToStaticMarkup(<SlideCard slide={d.slides[i]} slideIndex={i} layout={layout} masterBgColor={t.masterBgColor} masterDecorations={t.masterDecorations} themeColors={t.themeColors} themeFonts={t.themeFonts} scale={96} />);
    expect(html).toContain("試案");
    expect(diagnoseDeck(parseMd(MD), buildCatalog(t), t.layouts).filter((x) => /Sticker|Tracker/.test(x.message))).toEqual([]);
  });
  it("題名が 2 行で上まで届くページでは題名の右に寄せ、章の一覧は短い形にする", async () => {
    const t = await load(FILES.find((f) => f.includes("技術報告"))!);
    const long = deckAt(t, MD.replace("# 本文のページ", `# ${"とても長い題名の文が続いて".repeat(5)}`).replace("# 課題", "# 解決したい課題の一覧"));
    const strip = stripAt(t, long, 2)!;
    const title = layoutAt(t, long, 2).placeholders.find((p) => p.type === "title")!.style;
    expect(strip.box.x).toBeGreaterThanOrEqual(title.x + title.w);
    expect(strip.source).toContain("1/2");
  });
  it("右上にロゴがあれば、その左に置く", async () => {
    const t = await load(FILES[0]), d = deckAt(t), l = layoutAt(t, d, 2);
    const logo = { x: 11.2, y: 0.1, w: 1.5, h: 0.5, src: "data:," };
    const at = topStrip(d.slides[2], { ...l, images: [logo] as never }, bindContentByRole(d.slides[2], l.placeholders), t)!;
    expect(at.box.x + at.box.w).toBeLessThanOrEqual(11.2);
  });
  // #1301: 題名の枠が上端・横いっぱいのテンプレート。
  const wide = async (h: number, bodyY?: number) => {
    const t = await load(FILES.find((f) => f.includes("技術報告"))!);
    const place = <P extends { type: string; inferredFunction?: string; style: { y: number; h: number } }>(p: P): P =>
      p.type === "title" ? { ...p, style: { ...p.style, x: 0.5, y: 0.1, w: 12.33, h } }
        : bodyY !== undefined && p.inferredFunction !== "chrome" ? { ...p, style: { ...p.style, y: bodyY, h: 7 - bodyY } } : p;
    return { ...t, layouts: t.layouts.map((l) => ({ ...l, placeholders: l.placeholders.map(place) })) };
  };
  const titled = (n: number) => MD.replace("# 本文のページ", `# ${"題名の文字を並べて長くする".repeat(5).slice(0, n)}`);
  const warned = (t: TemplateData, md: string) => diagnoseDeck(parseMd(md), buildCatalog(t), t.layouts, t.themeColors, t.themeFonts, t).filter((x) => /Sticker|Tracker/.test(x.message));

  it.each([20, 36, 44, 52, 60])("題名が上端の幅いっぱいでも、%d 字の題名で札と章の一覧が出る（#1301）", async (n) => {
    const t = await wide(0.55), d = deckAt(t, titled(n)), strip = stripAt(t, d, 2)!;
    expect(strip.source).toContain("試案");
    expect(strip.source).toContain("現状");
    const layout = layoutAt(t, d, 2);
    const hits = layout.placeholders.filter((p) => p.type !== "title" && p.style.w > 0 && p.style.y < strip.box.y + strip.box.h && p.style.y + p.style.h > strip.box.y);
    expect(hits.map((p) => p.name)).toEqual([]);
    if (n >= 36) expect(strip.box.y).toBeGreaterThanOrEqual(0.65); // 題名の下
    expect(warned(t, titled(n))).toEqual([]);
  });
  it("題名の横に札だけが入る長さでは、札は今までの所のまま、出ない章の一覧を知らせる（#1301）", async () => {
    const t = await wide(0.55), strip = stripAt(t, deckAt(t, titled(28)), 2)!;
    expect(strip.box.y).toBeLessThan(0.2);
    expect(strip.source).toContain("試案");
    const [issue, ...rest] = warned(t, titled(28));
    expect(issue.message).toContain("章一覧（Tracker）を表示できません");
    expect(issue.message).not.toContain("Sticker");
    expect(rest).toEqual([]);
  });
  it("題名の下にも空きが無ければ、描かずに、どのページの何が出ないかを知らせる（#1301）", async () => {
    const t = await wide(0.55, 0.7), d = deckAt(t, titled(44));
    expect(stripAt(t, d, 2)).toBeUndefined();
    const issues = warned(t, titled(44));
    expect(issues.map((i) => [i.slideIndex, i.id])).toEqual([[2, "unbound-content"]]);
    expect(issues[0].message).toContain("右上のラベル（Sticker）と章一覧（Tracker）を表示できません");
  });
  it("書いていないページには何も足さない", async () => {
    const t = await load(FILES[0]);
    expect(stripAt(t, deckAt(t, "# 表紙\n\n---\n\n# 本文\n\n- a\n\n---\n\n# 次"), 1)).toBeUndefined();
  });
});

describe("出典の書き忘れ（source-missing）", () => {
  const CHART = "```mermaid\npie\n  \"a\" : 1\n  \"b\" : 2\n```";
  const DATA = "```diagram\ntype: xychart\nnodes: []\nxychart:\n  categories: [a, b]\n  series:\n    - { kind: bar, name: n, values: [1, 2] }\n```";
  const at = (...pages: string[]) => diagnoseDeck(parseMd(["# 表紙", ...pages.map((p, i) => `# ページ${i}\n\n${p}`)].join("\n\n---\n\n"))).filter((i) => i.id === "source-missing").map((i) => i.slideIndex);
  it("ほかのページに出典があるデッキの、数字の図表だけに出る", () => {
    expect(at(`${DATA}\n\nSource: 社内`, DATA, "| a | b |\n|---|---|\n| 甲 | 12 |", CHART, "| a | b |\n|---|---|\n| 甲 | 良い |", "- 文だけ")).toEqual([2, 3, 4]);
  });
  it("出典を 1 つも書かないデッキ、本文に「出典：」と書いたページには出ない", () => {
    expect(at(DATA, CHART)).toEqual([]);
    expect(at(`${DATA}\n\nSource: 社内`, `- 出典：公表値\n\n${DATA}`)).toEqual([]);
  });
});
