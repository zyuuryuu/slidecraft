/**
 * sparse-slides-977.test.tsx — #977 の残り: 箇条書き 3 行や箱 3 つの図でも、枠の高さと幅を使う。
 * 文字の大きさは変えない（比較・数値・手順の面の中だけは別・panel-settle）。社外テンプレは、項目の間だけを広げる。
 */
import React from "react";
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { gapAbovePt, spreadXml } from "../src/engine/list-indent";
import { bodyTextHeightPt } from "../src/engine/text-fit";
import { nativeDiagramSpec, figureDrawRegion, enlargedDiagramRegion, diagramExtent, isChartSpec } from "../src/engine/figure-draw-region";
import { paintedExtent } from "../src/engine/figure-painted-extent";
import { fitTransform } from "../src/engine/draw-target";
import { figureRegions } from "../src/engine/visual-placement";
import { slideFigures } from "../src/engine/slide-figures";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { MAX_SPREAD } from "../src/engine/body-balance";
import { parseMd } from "../src/engine/md-parser";
import { SlideCard } from "../src/components/SlidePreview";
import * as S from "../src/mcp/session";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const ROOMY = FILES.filter((f) => !f.includes("公文書"));
const bytesOf = (f: string) => new Uint8Array(readFileSync(resolve(DIR, f)));
const ONE = "Content.1Body.Single", TWO = "Column.2Body.Equal";
const mdOf = (body: string, pin: string) => `# 表紙\n\n---\n\n<!-- slide: ${pin} -->\n# 要点\n\n${body}\n\n---\n\n# 次\n\n- 終わり`;
const slideOf = (body: string, pin = ONE) => parseMd(mdOf(body, pin)).slides[1];
const list = (n: number) => Array.from({ length: n }, (_, i) => `- 項目${i + 1}`).join("\n");
const flow = (n: number, dir = "LR", extra = "") => `\`\`\`diagram\ntype: flowchart\ndirection: ${dir}\nnodes:\n${Array.from({ length: n }, (_, i) => `  - {id: n${i}, label: 工程${i}}\n`).join("")}edges:\n${Array.from({ length: n - 1 }, (_, i) => `  - {from: n${i}, to: n${i + 1}}\n`).join("")}${extra}\`\`\``;
const ph = (t: TemplateData, body: string, pin: string, name: string) => findSlideLayout(t, slideOf(body, pin), pin)!.placeholders.find((p) => p.name === name)!;
const paras = (body: string) => slideOf(body).placeholders.find((p) => p.idx === "1")!.paragraphs;
const drawn = (t: TemplateData, body: string) => {
  const slide = slideOf(body);
  const [r] = figureRegions(slide, findSlideLayout(t, slide, ONE)!.placeholders);
  const spec = nativeDiagramSpec(slideFigures(slide)[0])!;
  return { r, spec, region: figureDrawRegion(r) };
};
const slideXml = async (file: string, md: string) => {
  const s = S.createSession(null);
  await S.newProject(s, bytesOf(file), md);
  return (await JSZip.loadAsync((await S.exportPptxBytes(s)).bytes)).file("ppt/slides/slide2.xml")!.async("string");
};

describe.each(ROOMY)("%s", (file) => {
  it("箇条書き 3 行は項目の間を広げ、本文が枠の高さの 3 割以上を占める。広げ方は上限までで、項目が多いほど小さい", async () => {
    const t = await loadTemplate(bytesOf(file));
    const raw = t.layouts.find((l) => l.name === ONE)!.placeholders.find((p) => p.name === "Body.Center")!.style;
    const share = (n: number) => bodyTextHeightPt(paras(list(n)), ph(t, list(n), ONE, "Body.Center").style) / 72 / raw.h;
    const spread = (n: number) => ph(t, list(n), ONE, "Body.Center").style.levelSpacing![0].spread ?? 1;
    expect(share(3)).toBeGreaterThan(0.3);
    expect(spread(1)).toBeLessThanOrEqual(MAX_SPREAD); // ページごとに行の間隔が大きく違って見えないように
    for (const n of [2, 3, 4, 5, 6]) {
      expect(share(n)).toBeLessThan(0.7);
      expect(spread(n)).toBeGreaterThanOrEqual(spread(n + 1));
    }
    expect(spread(3)).toBeGreaterThan(2);
  });

  it("文字の大きさは変えず、PPTX とプレビューが同じあきで描く（R8）", async () => {
    const t = await loadTemplate(bytesOf(file));
    const { style } = ph(t, list(3), ONE, "Body.Center");
    const xml = await slideXml(file, mdOf(list(3), ONE));
    const sp = xml.match(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?name="Body\.Center"[\s\S]*?<\/p:sp>/)![0];
    expect(sp).not.toMatch(/\bsz="/);
    const pct = [...sp.matchAll(/<a:spcBef><a:spcPct val="(\d+)"\/>/g)].map((m) => Number(m[1]) / 100000);
    const gap = gapAbovePt(paras(list(3)), 1, style.levelSpacing, style.fontSize);
    expect(pct).toHaveLength(2); // 先頭の段落には書かない
    for (const v of pct) expect(v * style.fontSize * 1.2).toBeCloseTo(gap, 2);
    const slide = slideOf(list(3));
    const html = renderToStaticMarkup(<SlideCard slide={slide} slideIndex={0} totalSlides={1} layout={findSlideLayout(t, slide, ONE)} scale={72} exportMode />);
    expect(Number(html.match(/margin-top:([\d.]+)px[^>]*>(?:(?!<\/div>).)*項目2/)?.[1])).toBeCloseTo(gap, 5);
  });

  it("列は行数が違っても同じあきで、行がそろう", async () => {
    const t = await loadTemplate(bytesOf(file));
    const md = `<!-- col -->\n${list(2)}\n\n<!-- col -->\n${list(4)}`;
    const [a, b] = ["Body1.Left", "Body2.Right"].map((n) => ph(t, md, TWO, n).style.levelSpacing![0].spread);
    expect(a).toBeGreaterThan(1);
    expect(a).toBe(b);
  });

  it("箱 3 つの図は枠に合わせて大きくし、文字は本文の大きさまで。描いたものは枠の中に収まる", async () => {
    const t = await loadTemplate(bytesOf(file));
    for (const dir of ["LR", "TB"]) {
      const { r, spec, region } = drawn(t, flow(3, dir));
      const f = r.ph!.style;
      const { scale, offsetX, offsetY } = fitTransform(diagramExtent(spec)!, region!);
      const p = paintedExtent(spec)!;
      expect(scale).toBeGreaterThan(1.1);
      expect(p.maxFontPt * scale).toBeLessThanOrEqual(f.fontSize + 1e-6);
      expect(p.minX * scale + offsetX).toBeGreaterThanOrEqual(f.x);
      expect(p.maxX * scale + offsetX).toBeLessThanOrEqual(f.x + f.w);
      expect(p.minY * scale + offsetY).toBeGreaterThanOrEqual(f.y);
      expect(p.maxY * scale + offsetY).toBeLessThanOrEqual(f.y + f.h);
    }
  });

  it("図の横の少ない本文も、本文の始まる高さから読ませる。表の横も同じ", async () => {
    const t = await loadTemplate(bytesOf(file));
    const raw = t.layouts.find((l) => l.name === TWO)!.placeholders.find((p) => p.name === "Body1.Left")!.style;
    const md = `${list(2)}\n\n${flow(3, "TB")}`; // 横長の図は本文の下へ置く（#1074）
    const { style } = ph(t, md, TWO, "Body1.Left");
    expect(style.y).toBe(raw.y);
    const { y, h } = ph(t, `${list(2)}\n\n| A | B |\n|---|---|\n| 1 | 2 |`, TWO, "Body1.Left").style; // 幅は表の側へ寄せる（body-figure-split）
    expect({ y, h }).toEqual({ y: raw.y, h: raw.h });
  });
});

it("小見出しの直後のあきは、項目どうしのあきより狭い", () => {
  const p = [{ segments: [{ text: "見出し" }], heading: true }, { segments: [{ text: "a" }], bullet: true }, { segments: [{ text: "b" }], bullet: true }];
  const levels = [{ before: { lines: 0.5 }, spread: 4 }];
  expect(gapAbovePt(p, 1, levels, 10)).toBeCloseTo(12, 6);
  expect(gapAbovePt(p, 2, levels, 10)).toBeCloseTo(24, 6);
  const blank = [p[1], { segments: [] }, p[2]];
  expect([1, 2].map((i) => gapAbovePt(blank, i, levels, 10))).toEqual([6, 6]); // 空行の前後は広げない
  expect(spreadXml(p, 0, levels)).toBe("");
  expect(spreadXml(p, 1, levels)).toBe('<a:spcBef><a:spcPct val="100000"/></a:spcBef>');
});

it("散布図もグラフとして扱い、横の本文を動かさない（#1062）", () => {
  const scatter = parseDiagramYaml("type: scatter\nnodes: []\nscatter:\n  series:\n    - points:\n        - {label: a, x: 1, y: 2}")!;
  expect(isChartSpec(scatter)).toBe(true);
});

it("グループの枠やラベルも枠の中に収まる。グラフは対象にしない", () => {
  const frame = { x: 0.5, y: 0.5, w: 12, h: 6.5 };
  // 全部の箱がグループに入る図と、外にも箱がある図（枠そのものが箱として置かれる・#1328）
  for (const grouped of [/(id: n[012]), /g, /(id: n[01]), /g]) {
    const body = flow(3, "LR", "groups:\n  - {id: g, label: 社内}\n").replace(grouped, "$1, group: g, ").replace(/```(diagram)?\n?/g, "");
    const spec = parseDiagramYaml(body)!;
    const region = enlargedDiagramRegion(spec, frame, 20)!;
    const { scale, offsetX } = fitTransform(diagramExtent(spec)!, region);
    const p = paintedExtent(spec)!;
    if (spec.nodes.every((n) => n.group)) expect(p.minX).toBeLessThan(diagramExtent(spec)!.minX); // 前提: 枠は箱より外に出る
    expect(p.minX * scale + offsetX).toBeGreaterThanOrEqual(frame.x);
    expect(p.maxX * scale + offsetX).toBeLessThanOrEqual(frame.x + frame.w);
  }
  expect(enlargedDiagramRegion(parseDiagramYaml("type: pie\nnodes:\n  - {id: a, label: a, value: 1}\n  - {id: b, label: b, value: 2}")!, frame, 20)).toBeUndefined();
});

describe("対象外は変わらない", () => {
  it("社外のテンプレートは、項目の間を 1 行と 1/4 まで広げ、枠・文字の大きさ・図の置き方は変えない", async () => {
    const zip = await JSZip.loadAsync(bytesOf(FILES.find((f) => f.includes("技術報告"))!));
    zip.file("docProps/core.xml", (await zip.file("docProps/core.xml")!.async("string")).replace("SlideCraft</dc:creator>", "ACME</dc:creator>"));
    const t = await loadTemplate(await zip.generateAsync({ type: "uint8array" }));
    const layout = t.layouts.find((l) => l.name === ONE)!;
    const before = layout.placeholders.find((p) => p.name === "Body.Center")!;
    const after = ph(t, list(3), ONE, "Body.Center");
    expect({ ...after.style, levelSpacing: undefined }).toEqual({ ...before.style, levelSpacing: undefined });
    const gap = gapAbovePt(paras(list(3)), 1, after.style.levelSpacing, after.style.fontSize);
    expect(gap).toBeGreaterThan(gapAbovePt(paras(list(3)), 1, before.style.levelSpacing, before.style.fontSize));
    expect(gap).toBeLessThanOrEqual(1.25 * 1.2 * after.style.fontSize + 0.01);
    const { region } = drawn(t, flow(3));
    expect(region).toBeUndefined();
  });
});
