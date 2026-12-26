/**
 * uat-946-947-948.test.tsx — v0.6.0 の画面レビュー（2026-12-25）で見つかった 3 件。
 *  #946 横長の図が枠の幅いっぱいに描けているのに `arrange-cramped`（図の余白が小さすぎる）を出さない。
 *  #947 引用レイアウトの無いテンプレで、帰属（— 誰）が引用文より上に出ない。枠が足りなければ本文の最後の行に続ける。
 *  #948 AI 向けガイドの layout ブロックの見本が、同梱の全テンプレで（暗い Executive でも）読める。
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { loadTemplate, autoSelectLayout, findLayout, type LayoutInfo, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { slideBindingPlan } from "../src/engine/group-binding";
import { bindContentByRole } from "../src/engine/placeholder-binding";
import { generatePptx } from "../src/engine/placeholder-filler";
import { arrangeBody, FIGURE_CRAMPED } from "../src/engine/body-arrange";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { layoutBlockPrompt } from "../src/engine/layout-block-guide";
import { planLayoutBlock, paintLayoutBlock } from "../src/engine/layout-block-paint";
import { layoutBlockShapeXml } from "../src/engine/layout-block-ooxml";
import { renderPaintToSvg } from "../src/engine/svg-writer";
import type { SlideIR } from "../src/engine/slide-schema";

const BUNDLED_DIR = resolve(__dirname, "../public/templates/slide");
const FIXTURE_DIR = resolve(__dirname, "fixtures/templates");
const pptxIn = (dir: string) => readdirSync(dir).filter((f) => f.endsWith(".pptx")).map((f) => resolve(dir, f));
const load = (path: string) => loadTemplate(readFileSync(path));

const bundled: Array<{ name: string; tpl: TemplateData }> = [];
beforeAll(async () => {
  for (const p of pptxIn(BUNDLED_DIR)) bundled.push({ name: p.split("/").pop()!, tpl: await load(p) });
});
const executive = () => bundled.find((b) => b.name.includes("Executive"))!.tpl;

const COVER = "# 表紙\n\n---\n\n";
const issuesOf = (md: string, tpl: TemplateData) => diagnoseDeck(parseMd(COVER + md), buildCatalog(tpl), tpl.layouts, tpl.themeColors);

// ── #946 ──

const chain = (n: number) => {
  const ids = Array.from({ length: n }, (_, i) => `n${i}`);
  return "```diagram\ntype: flowchart\ndirection: LR\nnodes:\n" + ids.map((id, i) => `  - id: ${id}\n    label: 工程${i + 1}`).join("\n")
    + "\nedges:\n" + ids.slice(1).map((id, i) => `  - from: ${ids[i]}\n    to: ${id}`).join("\n") + "\n```";
};
const lines = (n: number) => Array.from({ length: n }, (_, i) => `- 項目${i + 1}：説明の文章が入ります`).join("\n");
const arranged = (body: number, nodes: number, mode = "stack") => `<!-- arrange: ${mode} -->\n# 流れ\n\n${lines(body)}\n\n${chain(nodes)}`;

describe("#946 arrange-cramped は、枠の幅いっぱいに描けた横長の図には出ない", () => {
  it("本文 2 行＋4 ノードの LR: 同梱の全テンプレで警告なし（stack・fill）", () => {
    expect(bundled.length).toBe(6);
    for (const { name, tpl } of bundled) for (const mode of ["stack", "fill"]) {
      expect(issuesOf(arranged(2, 4, mode), tpl).filter((i) => i.id.startsWith("arrange-") || i.id === "diagram-node-shrink"), `${name} ${mode}`).toEqual([]);
    }
  });
  it("本文が多くて図の高さが足りないときは警告が残る", () => {
    for (const { name, tpl } of bundled) expect(issuesOf(arranged(14, 4), tpl).map((i) => i.id), name).toContain("arrange-cramped");
  });
  it("幅いっぱいでも文字が読めないほど小さい図は diagram-node-shrink が知らせる", () => {
    for (const { name, tpl } of bundled) expect(issuesOf(arranged(2, 16), tpl).map((i) => i.id), name).toContain("diagram-node-shrink");
  });
  it("fill で本文の横の狭い列に入った図は、列の幅いっぱいでも警告する（幅を狭めたのは本文）", () => {
    const box = { x: 0, y: 0, w: 12, h: 5 };
    const a = arrangeBody({ box, textHeight: (w) => (w > 11 ? 4.9 : 5), aspect: 6 }, "fill");
    expect(a.figure.w).toBeLessThan(box.w);
    expect(a.issues).toContain(FIGURE_CRAMPED);
  });
});

describe("#946 「幅いっぱい」は、形の分かる図が実際に描ける場所があるときだけ", () => {
  const box = { x: 0, y: 0, w: 12, h: 5 };
  it("残りの高さが 0 なら警告", () => {
    expect(arrangeBody({ box, textHeight: () => 5, aspect: 15 }, "stack").issues).toContain(FIGURE_CRAMPED);
  });
  it("縦横比の分からない図は、これまでどおり余白の高さで判断する", () => {
    expect(arrangeBody({ box, textHeight: () => 4 }, "stack").issues).toContain(FIGURE_CRAMPED);
  });
});

// ── #947 ──

const QUOTE = "<!-- quote -->\n# お客様の声\n\n「資料づくりの時間が半分になった。」\n\n— 営業部 マネージャー";
const quoteDeck = parseMd(COVER + QUOTE + "\n\n---\n\n# 次へ\n\n- 本文");
const quoteSlide = quoteDeck.slides[1];
const layoutFor = (s: SlideIR, tpl: TemplateData): LayoutInfo => findLayout(tpl, autoSelectLayout(s, 1, 3, buildCatalog(tpl)))!;
const boxOf = (s: SlideIR, layout: LayoutInfo, text: string) => {
  const hit = slideBindingPlan(s, layout).assignments.find((a) => JSON.stringify(a.content.content).includes(text));
  return hit && layout.placeholders.find((p) => p.idx === hit.placeholder.idx);
};

describe("#947 引用の帰属は引用文より後ろに出る", () => {
  it("同梱・固定資料の全テンプレ: 帰属の枠は引用文の枠の下か右、または同じ枠。どちらも消えない", async () => {
    const all = [...bundled];
    for (const p of pptxIn(FIXTURE_DIR)) all.push({ name: p.split("/").pop()!, tpl: await load(p) });
    for (const { name, tpl } of all) {
      const layout = layoutFor(quoteSlide, tpl);
      const q = boxOf(quoteSlide, layout, "資料づくり")?.style, a = boxOf(quoteSlide, layout, "営業部")?.style;
      expect(q, name).toBeDefined();
      expect(a, name).toBeDefined();
      const below = a!.y >= q!.y + q!.h - 0.1, right = a!.x >= q!.x + q!.w - 0.1;
      expect(a === q || below || right, `${name}: ${layout.name}`).toBe(true);
      expect(slideBindingPlan(quoteSlide, layout).unbound.filter((u) => u.role === "body"), name).toEqual([]);
    }
  });
  it("Executive（引用レイアウトなし）: 上に帯のある Callout のレイアウトを選ばない", () => {
    const layout = layoutFor(quoteSlide, executive());
    expect(layout.name).not.toContain("Callout");
    expect(boxOf(quoteSlide, layout, "営業部")!.style.y).toBeGreaterThanOrEqual(boxOf(quoteSlide, layout, "資料づくり")!.style.y);
  });
  /** 本文枠が 1 つのレイアウトと、帰属の枠が上にあるレイアウトだけのテンプレ。 */
  const narrow = (keep: string[]): TemplateData => ({ ...executive(), layouts: executive().layouts.filter((l) => keep.includes(l.name)) });
  it("後ろに置ける 2 つ目の枠が無いテンプレ: 1 枠のレイアウトを選び、帰属は本文の最後の行に続く（プレビュー・PPTX とも）", async () => {
    const tpl = narrow(["Title.1Title.Single", "Content.1Body.Single+1Callout", "Content.1Body.Single"]);
    const layout = layoutFor(quoteSlide, tpl);
    expect(layout.name).toBe("Content.1Body.Single");
    const body = [...bindContentByRole(quoteSlide, layout.placeholders).values()].find((c) => c.idx === "1")!;
    const texts = body.paragraphs.map((p) => p.segments.map((s) => s.text).join("")).filter(Boolean);
    expect(texts).toEqual(["「資料づくりの時間が半分になった。」", "— 営業部 マネージャー"]);
    expect(issuesOf(QUOTE, tpl).map((i) => i.id)).not.toContain("unbound-content");

    const html = renderToStaticMarkup(<SlideCard slide={quoteSlide} slideIndex={1} totalSlides={3} layout={layout} masterBgColor={tpl.masterBgColor} themeColors={tpl.themeColors} themeFonts={tpl.themeFonts} scale={96} exportMode />);
    const xml = await (await JSZip.loadAsync(await generatePptx(quoteDeck, tpl))).file("ppt/slides/slide2.xml")!.async("string");
    for (const out of [html, xml]) {
      expect(out.split("営業部 マネージャー").length).toBe(2); // 1 回だけ
      expect(out.indexOf("営業部 マネージャー")).toBeGreaterThan(out.indexOf("資料づくり"));
    }
  });
  it("原稿は変えない: 帰属を本文に続けて描いても、Markdown の往復で同じ", () => {
    const tpl = narrow(["Title.1Title.Single", "Content.1Body.Single"]);
    const md = serializeMd(quoteDeck, { catalog: buildCatalog(tpl), layouts: tpl.layouts });
    expect(md.split("営業部 マネージャー").length).toBe(2);
    expect(parseMd(md).slides[1].placeholders).toEqual(quoteSlide.placeholders);
  });
  it("マーカーの無いスライドの 2 つ目の本文は、これまでどおり入らないと知らせる", () => {
    const plain: SlideIR = { ...quoteSlide, groupKind: undefined };
    const layout = executive().layouts.find((l) => l.name === "Content.1Body.Single")!;
    expect(slideBindingPlan(plain, layout).unbound.map((u) => u.idx)).toEqual(["2"]);
  });
});

// ── #948 ──

const guideSample = () => /```layout\n([\s\S]*?)\n```/.exec(layoutBlockPrompt())![1];
const BOX = { x: 0.8, y: 1.8, w: 11.7, h: 4.8 };
const LIGHT = { tx1: "1E293B", tx2: "334155", bg1: "FFFFFF", bg2: "F1F5F9", accent1: "1E2761" };
const DARK = { tx1: "F4F4F5", tx2: "D4D4D8", bg1: "18181B", bg2: "27272A", accent1: "E5A93C" };
const card = (bg: string, inner = "<p>本文</p>", css = "") => `<div style="background:${bg}; padding:20px${css}">${inner}</div>`;
const PALE = "color-mix(in srgb, var(--accent1) 12%, white)";
const svgOf = (src: string, themeColors: Record<string, string>) => renderPaintToSvg((t) => { paintLayoutBlock(t, src, BOX, { basePt: 18, themeColors }); });
const codes = (src: string, themeColors: Record<string, string>) => planLayoutBlock(src, BOX, { basePt: 18, themeColors }).issues.map((i) => i.code);

describe("#948 layout ブロックの文字は、色が無指定なら塗りの上で読める方のテーマ色になる", () => {
  it("ガイドの見本そのもの: 同梱の全テンプレで layout-block の指摘が 0 件", () => {
    for (const { name, tpl } of bundled) {
      expect(issuesOf(`# カード\n\n\`\`\`layout\n${guideSample()}\n\`\`\``, tpl).filter((i) => i.id.startsWith("layout-block")), name).toEqual([]);
    }
  });
  it("暗いテンプレの明るいカード: プレビューは bg1 の色、PPTX は bg1 のテーマ参照", async () => {
    expect(codes(card(PALE), DARK)).toEqual([]);
    expect(svgOf(card(PALE), DARK)).toContain(DARK.bg1);
    const xml = await layoutBlockShapeXml(card(PALE), BOX, { basePt: 18, themeColors: DARK });
    expect(JSON.stringify(xml)).toMatch(/schemeClr val=\\?"bg1\\?"/);
  });
  it("明るいテンプレの濃いカードも同じ", () => {
    expect(codes(card("var(--accent1)"), LIGHT)).toEqual([]);
  });
  it("色を書いた文字（親の div に書いたものも）は変えず、読みにくければ知らせる", () => {
    for (const src of [card(PALE, `<p style="color:var(--tx1)">本文</p>`), card(PALE, "<p>本文</p>", "; color:var(--tx1)")]) {
      expect(codes(src, DARK)).toContain("contrast");
      expect(svgOf(src, DARK)).toContain(DARK.tx1);
    }
  });
  it("今読めているブロックと、塗りの無い文字は tx1 のまま", () => {
    for (const src of [card(PALE), "<p>本文</p>"]) expect(svgOf(src, LIGHT)).toBe(svgOf(src.replace("<p>", `<p style="color:var(--tx1)">`), LIGHT));
    expect(svgOf("<p>本文</p>", DARK)).toContain(DARK.tx1);
  });
});
