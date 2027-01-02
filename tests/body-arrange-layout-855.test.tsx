/**
 * body-arrange-layout-855.test.tsx — #855（ADR-0044 D2）: `<!-- arrange: stack|fill -->` で本文と図・表 1 つを
 * 1 つの本文枠に並べる（stack＝上下、fill＝本文を主にして空いた場所に図）。
 *
 * 受け入れ基準（Issue #855）: stack/fill のスライドで、プレビュー（SlideCard）と PPTX の本文枠・図の枠が一致する
 * テスト＋Markdown 往復テスト＋golden（出力の sha256 を固定するスナップショット）。
 * 不変条件: マーカーの無いスライドは byte-identical（arrangedLayout が同じオブジェクトを返す＋既存 golden 不変）、
 * テンプレにレイアウトを足さない。
 */
import { tableFit, tableRowHeightsEmu, TABLE_CELL } from "../src/engine/table-layout";
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { createHash } from "crypto";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard, SLIDE_W, SLIDE_H } from "../src/components/SlidePreview";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { loadTemplate, autoSelectLayout, findLayout, type TemplateData, type LayoutInfo } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { generatePptx } from "../src/engine/placeholder-filler";
import { placedFigures } from "../src/engine/figure-placement";
import { figureRegions, bodyPlaceholders } from "../src/engine/visual-placement";
import { arrangedLayout, findSlideLayout, slideArrangement } from "../src/engine/body-arrange-layout";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import type { DeckIR, SlideIR } from "../src/engine/slide-schema";

const TPL_DIR = resolve(__dirname, "../public/templates/slide");
const TECH = resolve(TPL_DIR, "技術報告_スタンダード水色_TemplateOnly.pptx");
const PITCH = resolve(TPL_DIR, "セールスピッチ_Pitch_TemplateOnly.pptx");
const EMU = 914400;

const TABLE = "| 指標 | 2025 | 2026 |\n|---|---|---|\n| 売上 | 100 | 112 |\n| 利益 | 20 | 25 |";
const DIAG = "```diagram\ntype: flowchart\ndirection: TB\nnodes:\n  - id: a\n    label: 受付\n  - id: b\n    label: 審査\n  - id: c\n    label: 承認\nedges:\n  - from: a\n    to: b\n  - from: b\n    to: c\n```";
// 1×1 PNG, declared tall (ar=0.6) so the drawn aspect is known.
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const TALL_IMAGE = `![構成図](${PNG}){ar=0.6}`;
const SHORT = "- 売上は前年比 12% 増\n- 主因は新規顧客の獲得";
const LONG = Array.from({ length: 9 }, (_, i) => `- 論点${i + 1}：背景と課題、対応方針、期待効果、残るリスクを順に説明する`).join("\n");

/** 表紙 + 対象スライド（index 1）。 */
const deckOf = (body: string): DeckIR => parseMd(`# 表紙\n\n---\n\n# 対象\n\n${body}\n`);
const slideOf = (body: string) => deckOf(body).slides[1];

let tech: TemplateData, pitch: TemplateData;
beforeAll(async () => {
  tech = await loadTemplate(readFileSync(TECH));
  pitch = await loadTemplate(readFileSync(PITCH));
});
const resolved = (tpl: TemplateData, s: SlideIR, n = 2): LayoutInfo => findLayout(tpl, autoSelectLayout(s, 1, n, buildCatalog(tpl)))!;
const tplOf = (tpl: TemplateData) => ({ catalog: buildCatalog(tpl), layouts: tpl.layouts });

describe("記法と往復", () => {
  it("マーカーは arrange に入り、本文・図からは取り除かれる", () => {
    expect(slideOf(`<!-- arrange: stack -->\n${SHORT}\n\n${TABLE}`).arrange).toBe("stack");
    expect(slideOf(`${SHORT}\n\n<!--arrange:fill-->\n\n${DIAG}`).arrange).toBe("fill");
    const s = slideOf(`<!-- arrange: stack -->\n${SHORT}\n\n${TABLE}`);
    expect(JSON.stringify(s.placeholders)).not.toContain("arrange");
  });
  it("無印・未知の値は arrange を持たない（未知の値はコメントとして従来どおり捨てる）", () => {
    expect(slideOf(`${SHORT}\n\n${TABLE}`).arrange).toBeUndefined();
    expect(slideOf(`<!-- arrange: diagonal -->\n${SHORT}\n\n${TABLE}`).arrange).toBeUndefined();
  });
  it("コードフェンスの中のマーカー風の行はコードのまま", () => {
    const s = slideOf("- 本文\n\n```text\n<!-- arrange: stack -->\n```");
    expect(s.arrange).toBeUndefined();
    expect(s.code?.content).toContain("<!-- arrange: stack -->");
  });
  it("Markdown 往復で保たれる（テンプレあり・なし、stack・fill）", () => {
    for (const mode of ["stack", "fill"] as const) {
      const deck = deckOf(`<!-- arrange: ${mode} -->\n${SHORT}\n\n${TABLE}`);
      for (const t of [undefined, tplOf(tech)]) {
        const md = serializeMd(deck, t as never);
        expect(md).toContain(`<!-- arrange: ${mode} -->`);
        const again = parseMd(md);
        expect(again.slides[1].arrange).toBe(mode);
        expect(serializeMd(again, t as never)).toBe(md);
        expect(again.slides[1].table?.rows).toEqual(deck.slides[1].table?.rows);
      }
    }
  });
});

describe("配置とレイアウト選択", () => {
  it("図は ordinal 2（全面の solo にしない）、1 枠の本文レイアウトを選ぶ（2 列でない）", () => {
    const s = slideOf(`<!-- arrange: stack -->\n${SHORT}\n\n${DIAG}`);
    expect(placedFigures(s).map((p) => [p.ordinal, p.solo])).toEqual([["2", false]]);
    for (const tpl of [tech, pitch]) expect(bodyPlaceholders(resolved(tpl, s).placeholders)).toHaveLength(1);
    // without the marker: the 2-column layout, as before
    expect(bodyPlaceholders(resolved(tech, slideOf(`${SHORT}\n\n${DIAG}`)).placeholders).length).toBeGreaterThan(1);
  });
  it("画像も同じく（画像枠つきレイアウトを選ばない）", () => {
    const s = slideOf(`<!-- arrange: fill -->\n${SHORT}\n\n${TALL_IMAGE}`);
    const lay = resolved(pitch, s);
    expect(slideArrangement(s, lay)).toBeDefined();
    expect(figureRegions(s, arrangedLayout(s, lay).placeholders)[0].ph?.idx).not.toBe(bodyPlaceholders(lay.placeholders)[0].idx);
  });
  it("マーカーの無いスライドは同じレイアウトのオブジェクトがそのまま返る（byte-identical）", () => {
    const s = slideOf(TABLE); // 本文も並ぶスライドは body-figure-split が幅を分け直す
    const lay = resolved(tech, s);
    expect(arrangedLayout(s, lay)).toBe(lay);
    expect(findSlideLayout(tech, s, lay.name)).toBe(lay);
  });
});

const inside = (b: { x: number; y: number; w: number; h: number }, o: typeof b) =>
  b.x >= o.x - 1e-9 && b.y >= o.y - 1e-9 && b.x + b.w <= o.x + o.w + 1e-9 && b.y + b.h <= o.y + o.h + 1e-9;
const disjoint = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x + a.w <= b.x + 1e-9 || b.x + b.w <= a.x + 1e-9 || a.y + a.h <= b.y + 1e-9 || b.y + b.h <= a.y + 1e-9;

describe("分け方（stack・fill）", () => {
  it("stack: 本文が上・表がすぐ下（枠は残り全部、#1324）、元の本文枠の中で重ならない", () => {
    const s = slideOf(`<!-- arrange: stack -->\n${SHORT}\n\n${TABLE}`);
    const lay = resolved(tech, s);
    const a = slideArrangement(s, lay)!;
    expect(a.mode).toBe("stack");
    expect(a.figure.y).toBeGreaterThan(a.text.y + a.text.h - 1e-9);
    expect(a.figure.w).toBeCloseTo(a.text.w, 9);
    expect(a.figure.y + a.figure.h).toBeCloseTo(a.body.style.y + a.body.style.h, 9);
    expect(a.drawn.h).toBeLessThan(a.body.style.h / 2);
    for (const b of [a.text, a.figure]) expect(inside(b, a.body.style)).toBe(true);
    expect(disjoint(a.text, a.figure)).toBe(true);
    expect(a.issues).toEqual([]);
  });
  it("fill: 本文が短く横長の表 → 本文の下", () => {
    const s = slideOf(`<!-- arrange: fill -->\n${SHORT}\n\n${TABLE}`);
    const a = slideArrangement(s, resolved(tech, s))!;
    expect(a.figure.w).toBeCloseTo(a.body.style.w, 9);
    expect(a.figure.y).toBeGreaterThan(a.text.y);
  });
  it("fill: 本文が長く縦長の画像 → 狭めた本文の列の横", () => {
    const s = slideOf(`<!-- arrange: fill -->\n${LONG}\n\n${TALL_IMAGE}`);
    const a = slideArrangement(s, resolved(tech, s))!;
    expect(a.figure.x).toBeGreaterThanOrEqual(a.text.x + a.text.w - 1e-9);
    expect(disjoint(a.text, a.figure)).toBe(true);
    expect(a.issues).toEqual([]);
  });
});

/** The `<a:xfrm>`/`<p:xfrm>` off/ext (inches) of the first element of the slide XML matching `marker`. */
function xfrmAfter(xml: string, marker: RegExp): { x: number; y: number; w: number; h: number } {
  const at = xml.search(marker);
  expect(at, String(marker)).toBeGreaterThanOrEqual(0);
  const m = /<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(xml.slice(at))!;
  return { x: +m[1] / EMU, y: +m[2] / EMU, w: +m[3] / EMU, h: +m[4] / EMU };
}
/** The absolutely positioned SlideCard box (inches) whose markup contains `text` (innermost such box). */
function previewBox(html: string, text: string): { x: number; y: number; w: number; h: number } {
  const at = html.indexOf(text);
  expect(at, text).toBeGreaterThanOrEqual(0);
  const re = /<div style="position:absolute;left:([\d.]+)%;top:([\d.]+)%;width:([\d.]+)%;height:([\d.]+)%/g;
  let last: RegExpExecArray | undefined;
  for (let m = re.exec(html); m && m.index < at; m = re.exec(html)) last = m;
  return { x: (+last![1] / 100) * SLIDE_W, y: (+last![2] / 100) * SLIDE_H, w: (+last![3] / 100) * SLIDE_W, h: (+last![4] / 100) * SLIDE_H };
}
const close = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => {
  for (const k of ["x", "y", "w", "h"] as const) expect(Math.abs(a[k] - b[k]), k).toBeLessThan(0.02);
};

const GOLDEN = [
  `# 上下に並べる\n\n<!-- arrange: stack -->\n${SHORT}\n\n${TABLE}`,
  `# 空いた場所（下）\n\n<!-- arrange: fill -->\n${SHORT}\n\n${TABLE}`,
  `# 空いた場所（横）\n\n<!-- arrange: fill -->\n${LONG}\n\n${DIAG}`,
];
const goldenDeck = parseMd(["# 並べ方の代表", ...GOLDEN].join("\n\n---\n\n") + "\n");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const card = (tpl: TemplateData, i: number) => {
  const s = goldenDeck.slides[i];
  const layout = findSlideLayout(tpl, s, autoSelectLayout(s, i, goldenDeck.slides.length, buildCatalog(tpl)));
  return renderToStaticMarkup(
    <SlideCard slide={s} slideIndex={i} totalSlides={goldenDeck.slides.length} layout={layout} masterBgColor={tpl.masterBgColor}
      masterDecorations={tpl.masterDecorations} masterStaticTexts={tpl.masterStaticTexts} masterBackgroundGradient={tpl.masterBackgroundGradient}
      themeColors={tpl.themeColors} themeFonts={tpl.themeFonts} scale={96} exportMode />,
  );
};

for (const [name, get] of [["技術報告", () => tech], ["Pitch", () => pitch]] as const) {
  describe(`プレビューと PPTX の一致（R8）— ${name}`, () => {
    it("本文枠と表の枠が、PPTX の xfrm とプレビューの箱で同じ（stack・fill）", async () => {
      const tpl = get();
      const zip = await JSZip.loadAsync(await generatePptx(goldenDeck, tpl));
      for (const i of [1, 2]) {
        const s = goldenDeck.slides[i];
        const a = slideArrangement(s, resolved(tpl, s, goldenDeck.slides.length))!;
        const xml = await zip.file(`ppt/slides/slide${i + 1}.xml`)!.async("string");
        const bodyIdx = a.body.idx;
        close(xfrmAfter(xml, new RegExp(`<p:ph[^>]*idx="${bodyIdx}"`)), a.text);
        // The table stands at the top of its box, as high as its rows (#1324: with larger text than the base size).
        const box = { ...a.figure, fontSize: a.body.style.fontSize };
        const rows = s.table!.rows;
        expect(tableFit(rows, box).fontPt).toBeGreaterThan(TABLE_CELL.fontPt);
        const h = tableRowHeightsEmu(rows, box).reduce((x, y) => x + y, 0) / EMU;
        expect(h).toBeLessThanOrEqual(a.figure.h + 1e-6);
        close(xfrmAfter(xml, /<p:graphicFrame>/), { ...a.figure, h });
        const html = card(tpl, i);
        close(previewBox(html, "売上は前年比"), a.text);
        close(previewBox(html, "<table"), a.figure);
      }
    });
    it("golden: slide XML と SlideCard SSR の sha256", async () => {
      const tpl = get();
      const zip = await JSZip.loadAsync(await generatePptx(goldenDeck, tpl));
      const out: Record<string, string> = {};
      for (const i of [1, 2, 3]) {
        out[`pptx slide${i + 1}`] = sha(await zip.file(`ppt/slides/slide${i + 1}.xml`)!.async("string"));
        out[`html ${i}`] = sha(card(tpl, i));
      }
      expect(out).toMatchSnapshot();
    });
  });
}

describe("診断（never-silent）", () => {
  const ids = (body: string, tpl = tech, pin?: string) => {
    const deck = pin ? parseMd(`# 表紙\n\n---\n\n<!-- slide: ${pin} -->\n# 対象\n\n${body}\n`) : deckOf(body);
    return diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts).filter((d) => d.id.startsWith("arrange-")).map((d) => [d.id, d.message]);
  };
  it("効かないとき（図・表が 2 つ・コード・図なし）は理由つきの info", () => {
    expect(ids(`<!-- arrange: stack -->\n${SHORT}\n\n${TABLE}\n\n${DIAG}`)[0]).toEqual(["arrange-not-applied", expect.stringContaining("2 つ以上")]);
    expect(ids(`<!-- arrange: stack -->\n${SHORT}\n\n\`\`\`ts\nconst a = 1;\n\`\`\``)[0]).toEqual(["arrange-not-applied", expect.stringContaining("コード")]);
    expect(ids(`<!-- arrange: fill -->\n${SHORT}`)[0]).toEqual(["arrange-not-applied", expect.stringContaining("図・表がありません")]);
  });
  it("2 列のレイアウトに pin されていれば横並びにした旨を出す", () => {
    expect(ids(`<!-- arrange: stack -->\n${SHORT}\n\n${DIAG}`, tech, "Column.2Body.Equal")[0]).toEqual(["arrange-not-applied", expect.stringContaining("横に並べました")]);
  });
  it("本文が多く図の余白が無い stack は warn（黙って潰さない）", () => {
    const many = Array.from({ length: 14 }, (_, i) => `- 項目${i + 1}：説明の文章が入ります`).join("\n");
    const got = ids(`<!-- arrange: stack -->\n${many}\n\n${DIAG}`);
    expect(got.map((g) => g[0])).toContain("arrange-cramped");
  });
  it("収まる並べ方では何も出さない", () => {
    expect(ids(`<!-- arrange: stack -->\n${SHORT}\n\n${TABLE}`)).toEqual([]);
    expect(ids(`<!-- arrange: fill -->\n${LONG}\n\n${TALL_IMAGE}`)).toEqual([]);
  });
});

describe("#1282 結論の行（Takeaway:）があるとき", () => {
  const BODY = `Takeaway: 受付の準備を先に終えると、残りは2日で済む\n\n<!-- arrange: stack -->\n\n- 5月まで：受付の机と名札をそろえる\n- 6月まで：会場の音響と照明を確かめる\n\n| 係 | 人数 | 状況 |\n| :-- | --: | :-- |\n| 受付 | 4 | 名札を印刷中 |\n| 会場 | 6 | 図面を確認中 |\n| 案内 | 3 | 地図を作成中 |`;
  it.each(readdirSync(TPL_DIR).filter((f) => f.endsWith(".pptx")))("%s: 本文の先頭に入る分も高さに数え、表に重ねない", async (file) => {
    const tpl = await loadTemplate(readFileSync(resolve(TPL_DIR, file)));
    const deck = deckOf(BODY);
    expect(diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts).filter((d) => d.id.startsWith("body-overflow"))).toEqual([]);
    const a = slideArrangement(deck.slides[1], resolved(tpl, deck.slides[1]))!;
    expect(a.text.y + a.text.h).toBeLessThanOrEqual(a.figure.y + 1e-6);
  });
});
