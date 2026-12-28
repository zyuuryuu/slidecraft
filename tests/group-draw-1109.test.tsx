/**
 * group-draw-1109.test.tsx — #1109: cards / steps / KPI / comparisons on a template that has NO layout for them are drawn
 * as shapes in its one body box. Nothing is lost, preview and export read one judgment (R8), and a template that has
 * the layouts is untouched.
 */
import React from "react";
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import TextFields from "../src/components/slide-form/TextFields";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { slideFigures } from "../src/engine/slide-figures";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { drawsGroups } from "../src/engine/figure-placement";
import { drawnSlide } from "../src/engine/group-draw";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { buildCatalog } from "../src/engine/template-catalog";
import { autoSelectLayout, loadTemplate, type TemplateData } from "../src/engine/template-loader";
import * as S from "../src/mcp/session";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const bytesOf = (f: string) => new Uint8Array(readFileSync(resolve(DIR, f)));

/** A bundled template cut down to what an Office-style company template has: title, section, one body, two columns. */
async function officeStyle(): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytesOf(FILES.find((f) => f.includes("技術報告"))!));
  const relsPath = "ppt/slideMasters/_rels/slideMaster1.xml.rels";
  let rels = await zip.file(relsPath)!.async("string");
  let master = await zip.file("ppt/slideMasters/slideMaster1.xml")!.async("string");
  let types = await zip.file("[Content_Types].xml")!.async("string");
  const keep = /<p:cSld name="(Title\.|Section\.|Content\.1Body\.Single|Column\.2Body\.Equal)/;
  for (const path of Object.keys(zip.files).filter((p) => /^ppt\/slideLayouts\/[^/]+\.xml$/.test(p))) {
    if (keep.test(await zip.file(path)!.async("string"))) continue;
    const file = path.split("/").pop()!;
    const rel = new RegExp(`<Relationship [^>]*slideLayouts/${file}"[^>]*/>`).exec(rels)![0];
    master = master.replace(new RegExp(`<p:sldLayoutId [^>]*r:id="${/ Id="([^"]+)"/.exec(rel)![1]}"[^>]*/>`), "");
    rels = rels.replace(rel, "");
    types = types.replace(new RegExp(`<Override [^>]*/ppt/slideLayouts/${file}"[^>]*/>`), "");
    zip.remove(path);
    zip.remove(`ppt/slideLayouts/_rels/${file}.rels`);
  }
  zip.file(relsPath, rels);
  zip.file("ppt/slideMasters/slideMaster1.xml", master);
  zip.file("[Content_Types].xml", types);
  return zip.generateAsync({ type: "uint8array" });
}

const PAGES: Record<string, { md: string; texts: string[] }> = {
  cards: {
    md: "<!-- card -->\n### :server: 可用性\n- 二重化した構成\n- 五分で検知\n\n<!-- card -->\n### :firewall: 安全性\n- 通信は暗号化\n\n<!-- card -->\n### :cloud: 拡張性\n- 台数を増やす",
    texts: ["可用性", "二重化した構成", "五分で検知", "安全性", "通信は暗号化", "拡張性", "台数を増やす"],
  },
  steps: {
    md: "<!-- step -->\n### 1. 準備\n- 質問を整理\n\n<!-- step -->\n### 2. 試行\n- 平日のみ\n\n<!-- step * -->\n### 3. 拡大\n- 全製品へ\n\n<!-- step -->\n### 4. 定着\n- 毎月確認",
    texts: ["準備", "質問を整理", "試行", "平日のみ", "拡大", "全製品へ", "定着", "毎月確認"],
  },
  kpis: {
    md: ["初回応答|2.1時間", "解決率|45%", "削減額|3,600万円", "満足度|92点"].map((k) => { const [h, v] = k.split("|"); return `<!-- kpi -->\n### ${h}\n- **${v}**\n- 前年より改善`; }).join("\n\n"),
    texts: ["初回応答", "解決率", "削減額", "満足度", "45%", "92点"],
  },
  compare: {
    md: ["全面導入", "段階導入", "現状維持"].map((h, i) => `<!-- compare -->\n### ${h}\n- 費用は${"高中低"[i]}い`).join("\n\n"),
    texts: ["全面導入", "段階導入", "現状維持", "費用は高い", "費用は中い", "費用は低い"],
  },
  beforeAfter: {
    md: "<!-- before -->\n### 現行\n- 通知は四十七件\n\n<!-- after -->\n### 見直し後\n- 通知は八件",
    texts: ["現行", "通知は四十七件", "見直し後", "通知は八件"],
  },
};
const deckMd = (body: string) => `# 表紙\n\n---\n\n# 見出し\n\n${body}\n\n---\n\n# 次\n\n- 終わり`;
const pageOf = (t: TemplateData, md: string) => {
  const slide = parseMd(md).slides[1];
  return { slide, layout: findSlideLayout(t, slide, autoSelectLayout(slide, 1, 3, buildCatalog(t)))! };
};
const card = (t: TemplateData, md: string) => {
  const { slide, layout } = pageOf(t, md);
  return renderToStaticMarkup(<SlideCard slide={slide} slideIndex={1} layout={layout} masterBgColor={t.masterBgColor} scale={96} isActive={false} onClick={() => {}} exportMode themeColors={t.themeColors} themeFonts={t.themeFonts} />);
};
/** Text without the spaces wrapping and Japanese/Latin spacing may add. */
const plain = (xml: string) => xml.replace(/<[^>]+>/g, "").replace(/\s/g, "");

describe("#1109 a template without card / step / KPI layouts", () => {
  let bytes: Uint8Array;
  let t: TemplateData;
  beforeAll(async () => { bytes = await officeStyle(); t = await loadTemplate(bytes); });

  it("is the kind of template meant: no repeated-group layout, but one with two columns", () => {
    const roles = buildCatalog(t);
    expect(roles.some((e) => e.groupKind)).toBe(false);
    expect(roles.some((e) => e.role === "columns")).toBe(true);
  });

  it.each(Object.entries(PAGES))("%s: every item is in the export and in the preview, inside the slide", async (_, { md, texts }) => {
    const src = deckMd(md);
    const session = S.createSession(null);
    await S.newProject(session, bytes, src);
    const { bytes: out } = await S.exportPptxBytes(session, "skip");
    const xml = await (await JSZip.loadAsync(out)).file("ppt/slides/slide2.xml")!.async("string");
    const html = card(t, src);
    for (const text of texts) {
      expect(plain(xml)).toContain(text);
      expect(plain(html)).toContain(text);
    }
    expect(xml.match(/prst="roundRect"/g)!.length).toBeGreaterThanOrEqual(2);
    for (const [, y, h] of xml.matchAll(/<a:off x="\d+" y="(\d+)"\/><a:ext cx="\d+" cy="(\d+)"\/>/g)) expect(Number(y) + Number(h)).toBeLessThanOrEqual(6858000);
    const ids = diagnoseDeck(parseMd(src), buildCatalog(t), t.layouts).filter((x) => x.slideIndex === 1).map((x) => x.id);
    expect(ids).not.toContain("unbound-content");
    expect(ids).not.toContain("layout-block-fit");
  });

  it("cards without a picture do not become captions under the empty frames of a photo layout", () => {
    const { slide } = pageOf(t, deckMd(PAGES.cards.md));
    const catalog = buildCatalog(t);
    const photo = { ...catalog.find((e) => e.role === "columns")!, name: "写真3枚", groupKind: "card" as const, groupCount: 3 };
    const withFrames = { ...photo, placeholders: photo.placeholders.map((p, i) => (i === 0 ? { ...p, role: "picture" as const } : p)) };
    expect(autoSelectLayout(slide, 1, 3, [...catalog, photo])).toBe("写真3枚");
    expect(autoSelectLayout(slide, 1, 3, [...catalog, withFrames])).toBe("Content.1Body.Single");
  });

  it("does not touch the manuscript: the stored slide and its Markdown keep the items", () => {
    const md = deckMd(PAGES.steps.md);
    const deck = parseMd(md);
    const before = serializeMd(deck);
    const { layout } = pageOf(t, md);
    const drawn = drawnSlide(deck.slides[1], layout);
    expect(drawn.code?.lang).toBe("layout");
    expect(drawn.groupKind).toBeUndefined();
    expect(serializeMd(deck)).toBe(before);
    expect(deck.slides[1].groupKind).toBe("step");
  });

  it("the form does not call a drawn item hidden", () => {
    const { slide, layout } = pageOf(t, deckMd(PAGES.cards.md));
    const html = renderToStaticMarkup(<TextFields slide={slide} layout={layout} onChange={() => {}} onEditMarkdown={() => {}} />);
    for (const h of ["可用性", "安全性", "拡張性"]) expect(html).toContain(h);
    expect(html).not.toContain("表示されません");
  });

  it("too much text is reported in the author's words, not as a layout block they never wrote", () => {
    const long = Array.from({ length: 6 }, (_, i) => `<!-- card -->\n### 項目${i}\n- ${"長い説明の文が続く".repeat(60)}`).join("\n\n");
    const fit = diagnoseDeck(parseMd(deckMd(long)), buildCatalog(t), t.layouts).filter((x) => x.id === "layout-block-fit");
    expect(fit.length).toBeGreaterThan(0);
    for (const x of fit) expect(x.message).toMatch(/^並べた項目: /);
  });

  it("three options keep three columns where the template has them; items holding a figure keep boxes of their own", () => {
    const three = parseMd(deckMd(PAGES.compare.md)).slides[1];
    expect(drawsGroups(three, [2, 3])).toBe(false);
    expect(drawsGroups(three, [2])).toBe(true);
    const table = parseMd(deckMd("<!-- card -->\n### 甲\n- あ\n\n<!-- card -->\n### 乙\n\n| a | b |\n|---|---|\n| 1 | 2 |")).slides[1];
    expect(slideFigures(table)).toHaveLength(1);
    expect(drawsGroups(table, [])).toBe(false);
  });
});

describe("#1109 a bundled template keeps its own layouts, and draws what they cannot hold", () => {
  it.each(FILES)("%s", async (f) => {
    const t = await loadTemplate(bytesOf(f));
    for (const { md } of [PAGES.steps, PAGES.kpis, PAGES.compare, PAGES.beforeAfter]) {
      const { slide, layout } = pageOf(t, deckMd(md));
      expect(drawnSlide(slide, layout)).toBe(slide);
    }
    const names = ["採用", "育成", "制度", "環境", "対話", "健康"]; // no bundled layout has six cards: 4 to 6 were lost
    const html = plain(card(t, deckMd(names.map((h) => `<!-- card -->\n### ${h}\n- 本文${h}`).join("\n\n"))));
    for (const h of names) expect(html).toContain(`本文${h}`);
  });
});

describe("the numbers of a KPI page are the page", () => {
  const contentOf = async (md: string) => {
    const t = await loadTemplate(await officeStyle());
    const slide = parseMd(deckMd(md)).slides[1];
    return drawnSlide(slide, findSlideLayout(t, slide, autoSelectLayout(slide, 1, 3, buildCatalog(t)))).code!.content;
  };
  const kpis = (...values: string[]) => values.map((v, i) => `<!-- kpi -->\n### 指標${i}\n- **${v}**\n- 前年より改善`).join("\n\n");
  it("three times the text when they fit on one line", async () => {
    expect(await contentOf(kpis("6.2分", "0.03%", "14か月"))).toContain('<h2 style="font-size:xxx-large');
  });
  it("smaller when a long one would wrap", async () => {
    const html = await contentOf(kpis("1,234,567,890円", "0.03%", "14か月", "92点"));
    expect(html).not.toContain("xxx-large");
    expect(html).toContain("1,234,567,890円");
  });
});
