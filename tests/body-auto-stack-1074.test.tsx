/**
 * body-auto-stack-1074.test.tsx — #1074: 短い本文の横で文字が読めないほど小さくなる横長の図は、本文の下に置く。
 */
import React from "react";
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTemplate, autoSelectLayout, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { diagramExtent, figureDrawRegion, nativeDiagramSpec } from "../src/engine/figure-draw-region";
import { paintedExtent } from "../src/engine/figure-painted-extent";
import { fitTransform } from "../src/engine/draw-target";
import { figureRegions } from "../src/engine/visual-placement";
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
const KEPT = ["Executive"]; // 列ごとの面（カード）がある
const TARGETS = FILES.filter((f) => !KEPT.some((k) => f.includes(k)));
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
  return { slide, raw, layout, r, spec, region, labelPt: fitTransform(diagramExtent(spec)!, region).scale * paintedExtent(spec)!.maxFontPt };
};
const issues = (t: TemplateData, body: string) => diagnoseDeck(deckOf(body), buildCatalog(t), t.layouts).filter((x) => x.slideIndex === 1).map((x) => x.id);
const textBox = (d: ReturnType<typeof drawn>) => d.layout.placeholders.find((p) => p.name === "Body1.Left")!.style;

describe.each(TARGETS)("%s", (file) => {
  it("箱 3 つの横長の図は本文の下へ。文字は 9pt 以上、本文の大きさ以下で、元の 2 枠の範囲に収まる", async () => {
    // 配布資料は本文が 12pt なので、箱 3 つは横に広げた列で足り、箱 5 つから下へ置く。
    const n = file.includes("公文書") ? 5 : 3;
    const d = drawn(await loadTemplate(bytesOf(file)), deckOf(`${TEXT}\n\n${flow(n)}`));
    const [a, b] = ["Body1.Left", "Body2.Right"].map((n) => d.raw.placeholders.find((p) => p.name === n)!.style);
    const text = textBox(d);
    expect(d.labelPt).toBeGreaterThanOrEqual(9);
    expect(d.labelPt).toBeLessThanOrEqual(a.fontSize + 1e-6);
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

it.each(KEPT)("%s は 2 列のまま", async (kind) => {
  const t = await loadTemplate(bytesOf(FILES.find((f) => f.includes(kind))!));
  const d = drawn(t, deckOf(`${TEXT}\n\n${flow(3)}`));
  expect(d.region.x).toBeGreaterThan(textBox(d).x + textBox(d).w - 0.01);
});

it("社外のテンプレは 2 列のまま（同じ layout）", async () => {
  const zip = await JSZip.loadAsync(bytesOf(TARGETS[0]));
  zip.file("docProps/core.xml", (await zip.file("docProps/core.xml")!.async("string")).replace("SlideCraft</dc:creator>", "ACME</dc:creator>"));
  const d = drawn(await loadTemplate(await zip.generateAsync({ type: "uint8array" })), deckOf(`${TEXT}\n\n${flow(3)}`));
  expect(d.layout).toBe(d.raw);
});
