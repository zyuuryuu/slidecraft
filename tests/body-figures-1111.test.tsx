/**
 * body-figures-1111.test.tsx — #1111: 本文と図がテンプレートの本文枠より多いページでも、図が 1 つも消えず、重ならない。
 * プレビュー・書き出し・診断が同じ枠を読み、枠の足りるテンプレートは変わらない。
 */
import React from "react";
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { figuresLayout } from "../src/engine/body-figures";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { parseMd } from "../src/engine/md-parser";
import { generatePptx } from "../src/engine/placeholder-filler";
import { buildCatalog } from "../src/engine/template-catalog";
import { autoSelectLayout, loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { bodyPlaceholders, figureRegions } from "../src/engine/visual-placement";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const load = (f: string) => loadTemplate(new Uint8Array(readFileSync(resolve(DIR, f))));
const TECH = FILES.find((f) => f.includes("技術報告"))!;

const TEXT = "- クラウドが伸びた\n- 保守は横ばい";
const BAR = '```diagram\ntype: xychart\nnodes: []\nxychart:\n  categories: ["2023", "2024"]\n  series:\n    - { kind: bar, name: 棒の系列, values: [20, 38] }\n```';
const TABLE = "| 項目 | 計画 |\n|---|--:|\n| 表の売上 | 133 |";
const PIE = '```mermaid\npie\n  "円の保守" : 56\n  "円の機器" : 44\n```';
const deck = (...parts: string[]) => parseMd(`# 表紙\n\n---\n\n# 題名\n\n${parts.join("\n\n")}\n\n---\n\n# 次\n\n- 終わり`);

/** 本文 1 枠と左右 2 列までしか無い、Office 風のテンプレート（読み込んだ後のレイアウトを絞る）。 */
async function upTo(columns: 1 | 2): Promise<TemplateData> {
  const t = await load(TECH);
  const names = ["Title.1Title.Single", "Content.1Body.Single", ...(columns === 2 ? ["Column.2Body.Equal"] : [])];
  return { ...t, layouts: t.layouts.filter((l) => names.includes(l.name)) };
}
const layoutOf = (t: TemplateData, d: ReturnType<typeof deck>) => findSlideLayout(t, d.slides[1], autoSelectLayout(d.slides[1], 1, 3, buildCatalog(t)))!;

type Rect = { x: number; y: number; w: number; h: number };
const apart = (a: Rect, b: Rect) => a.x + a.w <= b.x + 0.001 || b.x + b.w <= a.x + 0.001 || a.y + a.h <= b.y + 0.001 || b.y + b.h <= a.y + 0.001;

describe("#1111 枠より多い図", () => {
  it.each([
    ["本文と図 2 つ", 2, [TEXT, BAR, PIE], 3],
    ["本文と表と図", 2, [TEXT, TABLE, PIE], 3],
    ["本文と図 3 つ", 2, [TEXT, BAR, TABLE, PIE], 4],
    ["本文 1 枠だけのテンプレートで、本文と図 2 つ", 1, [TEXT, BAR, PIE], 3],
    ["本文 1 枠だけのテンプレートで、本文とグラフ 1 つ", 1, [TEXT, BAR], 2],
    ["本文 1 枠だけのテンプレートで、図だけ 2 つ", 1, [BAR, PIE], 2],
  ] as const)("%s: 全部に枠があり、元の本文の面の中で重ならない", async (_, columns, parts, need) => {
    const t = await upTo(columns);
    const d = deck(...parts);
    const layout = layoutOf(t, d);
    const boxes = bodyPlaceholders(layout.placeholders).map((p) => p.style);
    expect(boxes).toHaveLength(need);
    expect(figureRegions(d.slides[1], layout.placeholders).every((r) => r.ph)).toBe(true);
    const area = bodyPlaceholders(t.layouts.find((l) => l.name === "Content.1Body.Single")!.placeholders)[0].style;
    boxes.forEach((b, i) => {
      expect(b.y + b.h).toBeLessThanOrEqual(area.y + area.h + 0.01);
      boxes.slice(i + 1).forEach((o) => expect(apart(b, o)).toBe(true));
    });
    const ids = diagnoseDeck(d, buildCatalog(t), t.layouts).filter((x) => x.slideIndex === 1).map((x) => x.id);
    expect(ids).not.toContain("figure-dropped");
    expect(ids).not.toContain("visual-collision");
  });

  it("書き出しとプレビューの両方に、2 つ目の図も入る", async () => {
    const t = await upTo(2);
    const d = deck(TEXT, BAR, PIE);
    const xml = await (await JSZip.loadAsync(await generatePptx(d, t))).file("ppt/slides/slide2.xml")!.async("string");
    const html = renderToStaticMarkup(<SlideCard slide={d.slides[1]} slideIndex={1} layout={layoutOf(t, d)} masterBgColor={t.masterBgColor} scale={96} isActive={false} onClick={() => {}} exportMode themeColors={t.themeColors} themeFonts={t.themeFonts} />);
    for (const out of [xml, html]) for (const text of ["クラウドが伸びた", "2023", "円の保守"]) expect(out).toContain(text);
  });

  it("本文が多くて図が低くなるときは、本文を左、図を右に積む", async () => {
    const t = await upTo(2);
    const long = Array.from({ length: 7 }, (_, i) => `- ${i + 1} つ目の説明の文`).join("\n");
    const [text, a, b] = bodyPlaceholders(layoutOf(t, deck(long, BAR, PIE)).placeholders).map((p) => p.style);
    expect(a.x).toBeGreaterThan(text.x + text.w);
    expect(b.x).toBe(a.x);
    expect(b.y).toBeGreaterThan(a.y + a.h);
  });

  it("入りきらない量の文では分けず、描けない図を注意として知らせる", async () => {
    const t = await upTo(2);
    const huge = Array.from({ length: 30 }, (_, i) => `- ${i + 1} つ目の説明の文をここに長く書く`).join("\n");
    const lost = diagnoseDeck(deck(huge, BAR, PIE), buildCatalog(t), t.layouts).filter((x) => x.id === "figure-dropped");
    expect(lost.map((x) => x.level)).toEqual(["warn"]);
  });
});

describe("#1111 枠の足りるテンプレートは変わらない", () => {
  it.each(FILES)("%s", async (f) => {
    const t = await load(f);
    // 題名が左の帯にあるテンプレートでは、3 列に分けるとグラフが縦長の細い枠になる。文を上、グラフを下に並べ直す（body-place）。
    const sideBand = /Pitch|マガジン/.test(f);
    if (sideBand) {
      const charts = figureRegions(deck(TEXT, BAR, PIE).slides[1], layoutOf(t, deck(TEXT, BAR, PIE)).placeholders).map((r) => r.ph!.style);
      for (const c of charts) expect(c.w / c.h).toBeGreaterThan(0.9);
    }
    for (const d of [...(sideBand ? [] : [deck(TEXT, BAR, PIE)]), deck(TEXT, BAR), deck(BAR, PIE), deck(TEXT)]) {
      const layout = t.layouts.find((l) => l.name === autoSelectLayout(d.slides[1], 1, 3, buildCatalog(t)))!;
      expect(figuresLayout(d.slides[1], layout)).toBe(layout);
    }
  });
});
