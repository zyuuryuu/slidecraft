/**
 * body-auto-stack-1074.test.tsx — #1074: 短い本文の横で文字が読めないほど小さくなる横長の図は、本文の下に配置。
 */
import React from "react";
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTemplate, autoSelectLayout, type DecoRect, type LayoutInfo, type PlaceholderInfo, type StaticText, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog, type CatalogEntry } from "../src/engine/template-catalog";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { stackArea } from "../src/engine/stack-area";
import { figureDrawRegion, nativeDiagramSpec } from "../src/engine/figure-draw-region";
import { paintedExtent } from "../src/engine/figure-painted-extent";
import { bodyPlaceholders, figureRegions } from "../src/engine/visual-placement";
import { diagramNodeBoxes } from "../src/engine/diagram-painter";
import { renderDiagramToSvg } from "../src/engine/svg-writer";
import { overlaySvgOptions } from "../src/components/diagram-overlay-transform";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { bodyTextFit } from "../src/engine/text-fit";
import { serializeMd } from "../src/engine/md-serializer";
import { parseMd } from "../src/engine/md-parser";
import { SlideCard } from "../src/components/SlidePreview";
import * as S from "../src/mcp/session";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const CARDS = FILES.find((f) => f.includes("Executive"))!; // 列ごとにカードがある＝本文 1 枠のレイアウトに替わる
const TARGETS = FILES.filter((f) => f !== CARDS);
const bytesOf = (f: string) => new Uint8Array(readFileSync(resolve(DIR, f)));
const TEXT = "- 申請は画面から行う\n- 確認は 1 日以内";
const flow = (n: number, dir = "LR") => `\`\`\`diagram\ntype: flowchart\ndirection: ${dir}\nnodes:\n${Array.from({ length: n }, (_, i) => `  - {id: n${i}, label: 工程${i}}\n`).join("")}edges:\n${Array.from({ length: n - 1 }, (_, i) => `  - {from: n${i}, to: n${i + 1}}\n`).join("")}\`\`\``;
const deckOf = (body: string) => parseMd(`# 表紙\n\n---\n\n# 流れ\n\n${body}\n\n---\n\n# 次\n\n- 終わり`);
const drawn = (t: TemplateData, deck: ReturnType<typeof deckOf>) => {
  const slide = deck.slides[1];
  const name = autoSelectLayout(slide, 1, deck.slides.length, buildCatalog(t));
  const raw = t.layouts.find((l) => l.name === name)!;
  const layout = findSlideLayout(t, slide, name)!;
  const [r] = figureRegions(slide, layout.placeholders);
  const spec = nativeDiagramSpec(r.figure)!;
  const region = figureDrawRegion(r)!;
  return { slide, raw, layout, r, spec, region, labelPt: paintedExtent(spec, { omitTitle: true, useHeaderBar: false, region })!.minFontPt };
};
const issues = (t: TemplateData, body: string) => diagnoseDeck(deckOf(body), buildCatalog(t), t.layouts).filter((x) => x.slideIndex === 1).map((x) => x.id);
const textBox = (d: ReturnType<typeof drawn>) => d.layout.placeholders.find((p) => p.name === "Body1.Left")!.style;

describe.each(TARGETS)("%s", (file) => {
  it("横長の図は本文の下へ。図の文字は 14pt 以上で、元の 2 枠の範囲に収まる", async () => {
    // 配布資料は本文が小さく、箱 3 つは横に広げた列（body-figure-split）で 14pt に足りるので、箱 5 つから下へ置く。
    const n = file.includes("公文書") ? 5 : 3;
    const d = drawn(await loadTemplate(bytesOf(file)), deckOf(`${TEXT}\n\n${flow(n)}`));
    const [a, b] = ["Body1.Left", "Body2.Right"].map((n) => d.raw.placeholders.find((p) => p.name === n)!.style);
    const text = textBox(d);
    expect(d.labelPt).toBeGreaterThanOrEqual(14 - 1e-6);
    expect(d.region.y).toBeGreaterThanOrEqual(text.y + text.h - 1e-6);
    expect(text.w).toBeCloseTo(b.x + b.w - a.x, 6);
    for (const box of diagramNodeBoxes(d.spec, { omitTitle: true, region: d.region })!.values()) {
      expect(box.x).toBeGreaterThanOrEqual(a.x);
      expect(box.x + box.w).toBeLessThanOrEqual(b.x + b.w);
      expect(box.y + box.h).toBeLessThanOrEqual(Math.max(a.y + a.h, b.y + b.h));
    }
  });

  it("警告を増やさない（図の縮小の警告は消え、本文の枠からのはみ出しも出ない）", async () => {
    const t = await loadTemplate(bytesOf(file));
    for (const body of [`${TEXT}\n\n${flow(3)}`, `一文だけの説明を図の上に置きます。\n\n${flow(4)}`, `- 一\n- 二\n- 三\n- 四\n- 五\n\n${flow(3)}`]) {
      expect(issues(t, body).filter((id) => /overflow|shrink|cramped|unbound|collision/.test(id))).toEqual([]);
      const d = drawn(t, deckOf(body));
      const fit = bodyTextFit(d.slide.placeholders.find((p) => p.idx === "1")!.paragraphs, textBox(d));
      expect(fit.lines).toBeLessThan(fit.maxLines);
    }
  });

  it("プレビューと PPTX が同じ位置に描く（R8）", async () => {
    const t = await loadTemplate(bytesOf(file));
    const md = `# 表紙\n\n---\n\n# 流れ\n\n${TEXT}\n\n${flow(3)}\n\n---\n\n# 次\n\n- 終わり`;
    const d = drawn(t, parseMd(md));
    const html = renderToStaticMarkup(<SlideCard slide={d.slide} slideIndex={1} totalSlides={3} layout={d.layout} themeColors={t.themeColors} masterBgColor={t.masterBgColor} scale={96} exportMode />);
    const boxOf = (svg: string) => svg.match(/<rect [^>]*\bx="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/)!.slice(1);
    const want = boxOf(renderDiagramToSvg(d.spec, overlaySvgOptions(d.spec, d.region)));
    expect(html).toContain(`x="${want[0]}" y="${want[1]}" width="${want[2]}" height="${want[3]}"`);
    const s = S.createSession(null);
    await S.newProject(s, bytesOf(file), md);
    const xml = await (await JSZip.loadAsync((await S.exportPptxBytes(s)).bytes)).file("ppt/slides/slide2.xml")!.async("string");
    const body = xml.match(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?name="Body1\.Left"[\s\S]*?<\/p:sp>/)![0];
    expect(Number(body.match(/<a:off x="\d+" y="(\d+)"/)![1]) / 914400).toBeCloseTo(textBox(d).y, 4);
    const node = diagramNodeBoxes(d.spec, { omitTitle: true, region: d.region })!.get("n0")!;
    const offs = [...xml.matchAll(/<a:off x="(-?\d+)" y="(-?\d+)"\/>/g)].map((m) => [Number(m[1]) / 914400, Number(m[2]) / 914400]);
    expect(offs.some(([x, y]) => Math.abs(x - node.x) < 0.01 && Math.abs(y - node.y) < 0.01)).toBe(true);
  });

  it("Markdown に書き出して読み直しても、同じ並べ方になる", async () => {
    const t = await loadTemplate(bytesOf(file));
    const deck = deckOf(`${TEXT}\n\n${flow(3)}`);
    const md = serializeMd(deck, { catalog: buildCatalog(t), layouts: t.layouts } as never);
    expect(md).not.toContain("arrange");
    expect(drawn(t, parseMd(md)).region).toEqual(drawn(t, deck).region);
  });

  it("縦の図・表・グラフ・並べ方の指定があるスライドは、これまでどおり", async () => {
    const t = await loadTemplate(bytesOf(file));
    const beside = drawn(t, deckOf(`${TEXT}\n\n${flow(3, "TB")}`));
    expect(beside.region.x).toBeGreaterThan(textBox(beside).x + textBox(beside).w - 0.01);
    for (const v of ["| A | B |\n|---|---|\n| 1 | 2 |", "```diagram\ntype: pie\nnodes:\n  - {id: a, label: a, value: 1}\n  - {id: b, label: b, value: 2}\n```"]) {
      const deck = deckOf(`${TEXT}\n\n${v}`);
      const raw = t.layouts.find((l) => l.name === "Column.2Body.Equal")!;
      // 左右に並べたまま。幅は図の側へ寄せる（body-figure-split）。
      const [a, b] = ["Body1.Left", "Body2.Right"].map((n) => findSlideLayout(t, deck.slides[1], raw.name)!.placeholders.find((p) => p.name === n)!.style);
      const from = raw.placeholders.find((p) => p.name === "Body2.Right")!.style;
      expect([a.y, b.y, b.h]).toEqual([from.y, from.y, from.h]);
      expect(b.x).toBeGreaterThan(a.x + a.w);
      expect(b.w).toBeGreaterThan(from.w);
    }
    const marked = deckOf(`<!-- arrange: stack -->\n${TEXT}\n\n${flow(3)}`).slides[1];
    const one = t.layouts.find((l) => l.name === "Content.1Body.Single")!;
    expect(findSlideLayout(t, marked, one.name)!.placeholders.some((p) => p.idx.endsWith("855"))).toBe(true);
  });
});

describe("列ごとにカードがあるレイアウト（Executive）", () => {
  it("本文 1 枠のレイアウトに替え、カードの中で上下に置く。1 枚だけ読み出して書き戻しても同じ", async () => {
    const t = await loadTemplate(bytesOf(CARDS));
    const deck = deckOf(`${TEXT}\n\n${flow(3)}`);
    const d = drawn(t, deck);
    expect(d.raw.name).toBe("Content.1Body.Single");
    const card = d.raw.placeholders.find((p) => p.idx === "1")!.style;
    const text = d.layout.placeholders.find((p) => p.idx === "1")!.style;
    expect(d.labelPt).toBeGreaterThanOrEqual(14 - 1e-6);
    expect(d.region.y).toBeGreaterThanOrEqual(text.y + text.h - 1e-6);
    expect(d.region.x).toBeGreaterThanOrEqual(card.x);
    expect(d.region.y + d.region.h).toBeLessThanOrEqual(card.y + card.h + 1e-6);
    expect(issues(t, `${TEXT}\n\n${flow(3)}`).filter((id) => /overflow|shrink|cramped|unbound|collision|drop/.test(id))).toEqual([]);
    const pinned = { ...d.slide, layout: d.raw.name as never };
    expect(findSlideLayout(t, pinned, d.raw.name)!.placeholders.map((p) => p.style)).toEqual(d.layout.placeholders.map((p) => p.style));
  });

  it("替える先は同じマスターの中から選び、出典の行が入る枠を失うなら替えない", async () => {
    const catalog = buildCatalog(await loadTemplate(bytesOf(CARDS)));
    const pick = (body: string, change: (e: CatalogEntry) => Partial<CatalogEntry>) => autoSelectLayout(deckOf(body).slides[1], 1, 3, catalog.map((e) => ({ ...e, ...change(e) })));
    const two = (e: CatalogEntry) => e.name === "Column.2Body.Equal";
    const body = `${TEXT}\n\n${flow(3)}`;
    expect(pick(body, () => ({}))).toBe("Content.1Body.Single");
    expect(pick(body, (e) => (two(e) ? {} : { master: 2 }))).toBe("Column.2Body.Equal");
    const slots = (e: CatalogEntry) => ({ fieldSlots: two(e) ? [{ kind: "source" as const, idx: "30" }] : [] }) as Partial<CatalogEntry>;
    expect(pick(`${body}\n\nSource: 社内調べ`, slots)).toBe("Column.2Body.Equal");
    expect(pick(body, slots)).toBe("Content.1Body.Single");
  });
  it("縦の図は、これまでどおり 2 枚のカードに分ける", async () => {
    const d = drawn(await loadTemplate(bytesOf(CARDS)), deckOf(`${TEXT}\n\n${flow(3, "TB")}`));
    expect(d.raw.name).toBe("Column.2Body.Equal");
    expect(d.region.x).toBeGreaterThan(textBox(d).x + textBox(d).w - 0.01);
  });
});

describe("合わせてよい面（stackArea）", () => {
  const style = (x: number, y: number, w: number, h: number) => ({ x, y, w, h, fontSize: 18 }) as PlaceholderInfo["style"];
  const ph = (idx: string, x: number, y = 2) => ({ idx, name: idx, type: "body", shapeXml: "", style: style(x, y, 5, 4) }) as PlaceholderInfo;
  const two = [ph("1", 1), ph("2", 7)];
  const deco = (x: number, y: number, w: number, h: number) => ({ x, y, w, h }) as DecoRect;
  const area = (extra: Partial<LayoutInfo> = {}) => stackArea(two, { placeholders: two, ...extra })?.box;
  it("飾りの無い 2 列と、全体に敷かれた面は合わせる", () => {
    expect(area()).toEqual({ x: 1, y: 2, w: 11, h: 4 });
    expect(area({ decorations: [deco(0.5, 1.5, 12, 5)] })).toBeDefined();
  });
  it("列ごとの面・列の間の線・列の見出しの文字・間に挟まる枠があれば合わせない", () => {
    expect(area({ decorations: [deco(1, 2, 5, 4), deco(7, 2, 5, 4)] })).toBeUndefined();
    expect(area({ decorations: [deco(1, 2, 5, 4)] })).toBeUndefined();
    expect(area({ decorations: [deco(6.45, 2, 0.02, 4)] })).toBeUndefined();
    expect(area({ staticTexts: [{ text: "現状", style: style(1, 1.5, 3, 0.4) } as StaticText] })).toBeUndefined();
    expect(area({ placeholders: [...two, { ...ph("9", 6.2), type: "pic", style: style(6.2, 3, 0.6, 0.6) }] })).toBeUndefined();
  });
  it("枠線だけの囲み・薄い面が列ごとにあるレイアウトも、合わせない", () => {
    const frame = (look: object, ...xs: number[]) => xs.map((x) => ({ x, y: 1.9, w: 5.2, h: 4.2, color: "#808080", ...look }));
    for (const look of [{ hollow: true }, { alpha: 0.2 }]) {
      expect(area({ decorations: frame(look, 0.9, 6.9) }), JSON.stringify(look)).toBeUndefined();
      expect(area({ decorations: [{ x: 0, y: 0, w: 13.33, h: 7.5, color: "#808080", ...look }] }), JSON.stringify(look)).toBeDefined(); // 面全体の囲み
    }
  });
  it("斜めの線と回した飾りは、囲む箱ではなく実際に掛かる所で見る（#1119）", () => {
    const slanted = (x: number, y: number, w: number, h: number) => ({ ...deco(x, y, w, h), line: { x1: 0, y1: h, x2: w, y2: 0, width: 0.02 } }) as DecoRect;
    expect(area({ decorations: [slanted(1, 1, 5.2, 6)] })).toBeDefined(); // 背景の斜めの線。箱は 1 列目を覆うが、面ではない
    expect(area({ decorations: [slanted(6.2, 2, 0.6, 4)] })).toBeUndefined(); // 列の間を区切る斜めの線
    expect(area({ decorations: [{ ...deco(3.4, 1.4, 0.2, 5), rot: 90 } as DecoRect] })).toBeDefined(); // 1 列目の中で横になる細い帯
  });
  it("上下に並ぶ枠と、3 つ以上の枠は対象外", () => {
    const below = [ph("1", 1, 1), ph("2", 1, 5.2)];
    expect(stackArea(below, { placeholders: below })).toBeUndefined();
    const three = [...two, ph("3", 1, 6.5)];
    expect(stackArea(three, { placeholders: three })).toBeUndefined();
  });
});

// #1108: 会社のテンプレートも対象。手作り・社外の形のテンプレート全部で、図の種類ごとに見る。
const CORPUS = resolve(__dirname, "fixtures/templates");
const TYPES: Record<string, string> = {
  横長の流れ図: flow(5),
  縦の流れ図: flow(3, "TB"),
  シーケンス図: "```diagram\ntype: sequence\nnodes:\n  - {id: a, label: 利用者}\n  - {id: b, label: 受付}\n  - {id: c, label: 倉庫}\nedges:\n  - {from: a, to: b, label: 注文}\n  - {from: b, to: c, label: 在庫の確認}\n  - {from: c, to: b, label: 回答}\n```",
  タイムライン: "```mermaid\ntimeline\n  2022 : 試作\n  2023 : 部門で利用\n  2024 : 全社へ\n  2025 : 社外へ\n```",
};
describe.each(readdirSync(CORPUS).filter((f) => f.endsWith(".pptx")))("会社のテンプレートの形: %s", (file) => {
  it("どの図も、文字は横に置いたときより小さくならないか 14pt 以上ある。下に置いた図は、書いた向きのままで、横より文字か図が 1.3 倍以上大きいか、横では向きが変わる図", async () => {
    const t = await loadTemplate(new Uint8Array(readFileSync(resolve(CORPUS, file))));
    const catalog = buildCatalog(t);
    const before = catalog.map((e) => ({ ...e, stack: { box: { x: 0, y: 0, w: 1, h: 1 }, style: {} as never } })); // 1 枠への切り替えをしない＝直す前の選択
    for (const [name, body] of Object.entries(TYPES)) {
      const deck = deckOf(`${TEXT}\n\n${body}`);
      const slide = deck.slides[1];
      const size = (layout: LayoutInfo | undefined) => {
        const r = layout && figureRegions(slide, layout.placeholders)[0];
        const spec = r?.ph && nativeDiagramSpec(r.figure);
        const region = r?.ph && figureDrawRegion(r);
        const e = spec && paintedExtent(spec, { omitTitle: true, useHeaderBar: false, region });
        const turned = !!spec && (region?.arranged?.direction ?? spec.direction) !== spec.direction;
        return e ? { pt: e.minFontPt, area: (e.maxX - e.minX) * (e.maxY - e.minY), turned } : { pt: 0, area: 0, turned: false }; // 0 = 枠が無く、描かれない
      };
      const was = size(t.layouts.find((l) => l.name === autoSelectLayout(slide, 1, 3, before)));
      const layout = findSlideLayout(t, slide, autoSelectLayout(slide, 1, 3, catalog))!;
      const now = size(layout);
      expect(now.pt, name).toBeGreaterThanOrEqual(Math.min(was.pt, 14) - 1e-6);
      const [text, figure] = bodyPlaceholders(layout.placeholders).map((x) => x.style);
      const below = figure && figure.y >= text.y + text.h - 0.01;
      if (!below) continue;
      expect(now.turned, name).toBe(false); // 書いた向きのまま
      if (!was.turned) expect(Math.max(now.pt / was.pt, Math.sqrt(now.area / was.area)), name).toBeGreaterThanOrEqual(1.3 - 1e-6);
    }
  });
});
