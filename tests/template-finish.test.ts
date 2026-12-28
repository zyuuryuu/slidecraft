/**
 * template-finish.test.ts — 同梱テンプレートの仕上げ（template-finish）と、文と図の幅の割り当て（body-figure-split）。
 *
 * 見た目の約束を、書き出したテンプレートから読んで確かめる:
 *  - 題名・本文・表・図の左端が 1 本にそろう。並ぶ列は等幅・等間隔（主と補足、文と写真の 2 種だけは比を持つ）。
 *  - 面に載る文字は面の内側に収まり、読める明るさの差がある。
 *  - 題名は 2 行になってもスライドの上端からはみ出さず、本文と重ならない。
 *  - 文と図を並べたとき、図の側が広い。社外のテンプレートでは変えない。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { presetToSpec, type StylePreset } from "../src/engine/template-presets";
import { BUILTIN_LAYOUTS, type LayoutDef, type LayoutPhDef } from "../src/engine/template-layout-library";
import { refineGeometry, withPanels } from "../src/engine/template-finish";
import { SLIDE_W } from "../src/engine/template-writer";
import { autoSelectLayout, loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { arrangedLayout, findSlideLayout } from "../src/engine/body-arrange-layout";
import { titleBoxHeight } from "../src/engine/title-fit";
import { bodyTextFit } from "../src/engine/text-fit";
import { generatePptx } from "../src/engine/placeholder-filler";
import { contrastRatio } from "../src/engine/layout-block-paint";
import { mix } from "../src/engine/table-colors";
import { figureRegions } from "../src/engine/visual-placement";
import { figureDrawRegion, nativeDiagramSpec } from "../src/engine/figure-draw-region";
import { paintedExtent } from "../src/engine/figure-painted-extent";
import { parseMd } from "../src/engine/md-parser";
import { PRESET_ARTIFACTS } from "../scripts/gen-preset-templates";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const bytesOf = (f: string) => readFileSync(resolve(DIR, f));
const PRESETS = PRESET_ARTIFACTS.map((a) => a.preset as StylePreset);
const ph = (d: LayoutDef, name: string) => d.placeholders.find((p) => p.name === name);
const light = (p: StylePreset) => presetToSpec(p).layouts!.filter((d) => d.family === "light");
const TABLE = "| 項目 | 額 |\n|---|---|\n| 利用料 | 1,200,000 円 |\n| 研修 | 50,000 円 |";
const slideOf = (body: string) => parseMd(`# 表紙\n\n---\n\n# 要点\n\n${body}\n\n---\n\n# 次\n\n- 終わり`).slides[1];

describe.each(PRESETS.map((p) => [p.name, p] as const))("%s", (_name, preset) => {
  it("締めの文の上下の短い線は、文字の左端にそろう", () => {
    for (const d of presetToSpec(preset).layouts!.filter((x) => x.name.startsWith("Closing."))) {
      const left = Math.min(...d.placeholders.map((p) => p.x));
      for (const r of (d.decos ?? []).filter((x) => x.h < 0.12 && x.w < 3)) expect(r.x, d.name).toBeCloseTo(left, 2);
    }
  });

  const defs = light(preset);

  it("左端がそろう: 題名の左端と、本文域のいちばん左の枠（面に載る枠は面の左端）が同じ", () => {
    if (preset.chrome === "sidebar") return; // 題名は左の帯の中にある
    for (const d of defs.filter((x) => /^(Content|Column|KPI|Chart|Table|Compare|Summary\.[23]|Media)/.test(x.name))) {
      const title = ph(d, "SlideTitle.Header")!;
      const panels = (d.decos ?? []).filter((x) => x.kind === "card" || x.tint !== undefined);
      const lefts = [...d.placeholders.filter((p) => p.y > title.y + title.h && p.type !== "sldNum"), ...panels].map((b) => b.x);
      expect(Math.min(...lefts), d.name).toBeCloseTo(title.x, 6);
    }
  });

  it("並ぶ列は同じ幅で、すき間も同じ。上端と下端もそろう", () => {
    const sets: Record<string, string[]> = {
      "Column.2Body.Equal": ["Body1.Left", "Body2.Right"], "Column.3Body.Equal": ["Body1.Left", "Body2.Center", "Body3.Right"],
      "Chart.2Chart.Equal": ["Body1.Left", "Body2.Right"], "KPI.3Value.Equal": ["Value1", "Value2", "Value3"],
      "Compare.2Option.Versus": ["OptionContent1.Left", "OptionContent2.Right"], "Summary.3Block.Equal": ["CardBody1", "CardBody2", "CardBody3"],
    };
    for (const [name, names] of Object.entries(sets)) {
      const d = defs.find((x) => x.name === name);
      if (!d) continue;
      const cols = names.map((n) => ph(d, n)!);
      const gaps = cols.slice(1).map((c, i) => c.x - (cols[i].x + cols[i].w));
      for (const c of cols) expect([c.w, c.y, c.h].map((v) => +v.toFixed(4)), `${name} ${c.name}`).toEqual([cols[0].w, cols[0].y, cols[0].h].map((v) => +v.toFixed(4)));
      for (const g of gaps) expect(g, name).toBeCloseTo(gaps[0], 6);
      expect(gaps[0], name).toBeGreaterThan(0.2);
    }
  });

  it("面に重なる文字の枠は、面の内側に収まり、明るさの差が 4.5 以上ある", () => {
    for (const d of defs) for (const panel of (d.decos ?? []).filter((x) => x.kind === "card" || x.tint !== undefined)) {
      const fill = panel.tint === undefined ? preset.palette[panel.color] : mix(preset.palette.canvas, preset.palette[panel.color], panel.tint);
      for (const p of d.placeholders.filter((q) => q.x < panel.x + panel.w && panel.x < q.x + q.w && q.y < panel.y + panel.h && panel.y < q.y + q.h)) {
        const at = `${d.name} ${p.name}`;
        expect(p.x, at).toBeGreaterThan(panel.x + 0.1);
        expect(p.x + p.w, at).toBeLessThan(panel.x + panel.w - 0.1);
        expect(p.y, at).toBeGreaterThan(panel.y);
        // 高さが中身に合う面（fit）は普通の量の高さで置いてあり、多いときは枠と一緒に伸びる（panel-fit.test.ts）
        if (!panel.fit) expect(p.y + p.h, at).toBeLessThan(panel.y + panel.h);
        if (!/^(Value|Step)/.test(p.name) && p.fontSize < 24) expect(contrastRatio(preset.palette[p.color], fill), at).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("本文は、どのレイアウトでも同じ高さから始まる", () => {
    const tops = defs.filter((d) => /^(Content\.1Body\.Single$|Column\.[23]Body|Chart|Table)/.test(d.name))
      .map((d) => [d.name, Math.min(...d.placeholders.filter((p) => /^(Body|Table|Chart)/.test(p.name)).map((p) => p.y))] as const);
    for (const [name, y] of tops) expect(y - tops[0][1], name).toBeLessThan(0.3); // カードに載る Executive は、面の余白ぶんだけ低い
  });

  it("淡い面の色（--bg2）は、地の色に近く、本文が読める", () => {
    const { palette: c } = preset;
    const surface = presetToSpec(preset).surface!;
    expect(surface).not.toBe(c.canvas);
    expect(contrastRatio(surface, c.canvas)).toBeLessThan(1.35);
    expect(contrastRatio(surface, c.bodyText)).toBeGreaterThan(4.5);
  });

  it("副題は 14pt 以上", () => {
    for (const d of defs) for (const p of d.placeholders.filter((q) => q.name === "SlideSubtitle.Header")) expect(p.fontSize, d.name).toBeGreaterThanOrEqual(14);
  });

  it("題名は 2 行でも上端からはみ出さず、下の枠と重ならない", () => {
    for (const d of defs) {
      const t = ph(d, "SlideTitle.Header");
      if (!t) continue;
      expect(t.y, d.name).toBeGreaterThanOrEqual(0.1);
      expect(t.h, d.name).toBeGreaterThanOrEqual(titleBoxHeight(t.fontSize, 2) - 1e-6);
      for (const p of d.placeholders.filter((q) => q !== t && q.y >= t.y + 0.01 && q.x < t.x + t.w && t.x < q.x + q.w)) expect(p.y, `${d.name} ${p.name}`).toBeGreaterThanOrEqual(t.y + t.h - 1e-6);
    }
  });

  it("出典はカードの外に、正しい向きの枠で置く", () => {
    for (const d of defs) for (const p of d.placeholders) {
      expect(p.h, `${d.name} ${p.name}`).toBeGreaterThan(0);
      if (!p.name.startsWith("Source.")) continue;
      for (const c of (d.decos ?? []).filter((x) => x.kind === "card")) expect(p.y, d.name).toBeGreaterThanOrEqual(c.y + c.h - 1e-6);
    }
  });

  it("数値の枠は文字の高さに合い、ラベルがすぐ下に続く", () => {
    const d = defs.find((x) => x.name === "KPI.3Value.Equal");
    if (!d) return;
    const [v, l] = [ph(d, "Value1")!, ph(d, "Label1")!];
    expect(l.y - (v.y + v.h)).toBeCloseTo(0, 6);
    expect(v.h * 72).toBeLessThan(v.fontSize * 1.6);
  });
});

it("知らない枠の名前は、黙って読み飛ばさない", () => {
  const d = BUILTIN_LAYOUTS.find((x) => x.name === "Column.2Body.Equal")!;
  const broken = { ...d, placeholders: d.placeholders.map((p): LayoutPhDef => (p.name === "Body1.Left" ? { ...p, name: "Body1" } : p)) };
  expect(() => refineGeometry(broken)).toThrow(/Body1\.Left/);
});

it("型の無いテンプレートと、面の無いレイアウトは変えない", () => {
  const d = BUILTIN_LAYOUTS.find((x) => x.name === "Content.1Body.Single")!;
  expect(withPanels(d, PRESETS[0].palette)).toBe(d);
});

describe("文と図・表を並べたスライド", () => {
  const pair = (t: TemplateData, body: string) => {
    const slide = slideOf(body);
    const name = autoSelectLayout(slide, 1, 3, buildCatalog(t));
    const layout = findSlideLayout(t, slide, name)!;
    return { slide, raw: t.layouts.find((l) => l.name === name)!, layout, boxes: ["Body1.Left", "Body2.Right"].map((n) => layout.placeholders.find((p) => p.name === n)!) };
  };

  it.each(FILES.filter((f) => !f.includes("Executive")))("%s: 表の側が広く、2 つの枠の外側の端とすき間は保つ。PPTX も同じ位置", async (file) => {
    const t = await loadTemplate(bytesOf(file));
    const { slide, raw, layout, boxes: [text, table] } = pair(t, `- 初年度は高い\n- 2 年目から下がる\n\n${TABLE}`);
    const [a, b] = ["Body1.Left", "Body2.Right"].map((n) => raw.placeholders.find((p) => p.name === n)!.style);
    expect(table.style.w).toBeGreaterThan(text.style.w * 1.15);
    expect(text.style.x).toBeCloseTo(a.x, 6);
    expect(table.style.x + table.style.w).toBeCloseTo(b.x + b.w, 6);
    expect(table.style.x - (text.style.x + text.style.w)).toBeCloseTo(0.6, 6);
    const fit = bodyTextFit(slide.placeholders.find((p) => p.idx === "1")!.paragraphs, text.style);
    expect(fit.lines).toBeLessThan(fit.maxLines);
    const zip = await JSZip.loadAsync(await generatePptx({ slides: [slideOf("- a"), slide, slideOf("- b")] }, t));
    const xml = await zip.file("ppt/slides/slide2.xml")!.async("string");
    expect(xml).toContain(`<a:off x="${Math.round(text.style.x * 914400)}" y="${Math.round(text.style.y * 914400)}"/><a:ext cx="${Math.round(text.style.w * 914400)}"`);
    expect(layout.name).toBe(raw.name);
  });

  it("文が長いときは文の列を狭めず、列にカードがあるテンプレートでは等幅のまま", async () => {
    const tech = await loadTemplate(bytesOf(FILES.find((f) => f.includes("技術報告"))!));
    const long = Array.from({ length: 9 }, (_, i) => `- 項目${i + 1}の説明は、この幅では 2 行になる長さの文章です`).join("\n");
    const l = pair(tech, `${long}\n\n${TABLE}`);
    expect(l.boxes[0].style.w).toBeGreaterThanOrEqual(l.boxes[1].style.w - 1e-6); // 等幅でも入らない量なら、文の列が広がる（body-place）
    const exec = pair(await loadTemplate(bytesOf(FILES.find((f) => f.includes("Executive"))!)), `- 初年度は高い\n\n${TABLE}`);
    expect(exec.layout.placeholders.map((p) => [p.style.x, p.style.w])).toEqual(exec.raw.placeholders.map((p) => [p.style.x, p.style.w]));
  });

  it("SlideCraft 以外が作ったテンプレートは、余白が 0 でも変えない", async () => {
    const zip = await JSZip.loadAsync(bytesOf(FILES.find((f) => f.includes("技術報告"))!));
    zip.file("docProps/core.xml", (await zip.file("docProps/core.xml")!.async("string")).replace("SlideCraft</dc:creator>", "ACME</dc:creator>"));
    const t = await loadTemplate(await zip.generateAsync({ type: "uint8array" }));
    const { slide, raw } = pair(t, `- 初年度は高い\n\n${TABLE}`);
    expect(arrangedLayout(slide, raw)).toBe(raw);
  });

  it.each(["sequenceDiagram\n  利用者->>受付: 申請を送る\n  受付->>会計: 金額を確認\n  会計-->>受付: 結果", "timeline\n  2026 : 検討\n  2027 : 試行\n  2028 : 停止"])("順序図・年表の側も広い: %s", async (code) => {
    const t = await loadTemplate(bytesOf(FILES.find((f) => f.includes("技術報告"))!));
    const { boxes: [text, figure] } = pair(t, `- 端末と受付の間は暗号化する\n- 失敗したら送り直す\n\n\`\`\`mermaid\n${code}\n\`\`\``);
    expect(figure.style.w).toBeGreaterThan(text.style.w * 1.15);
  });
});

it("結論（Takeaway）は、置き場の無い列のレイアウトでは題名の下に出る。副題があれば列の外に出る", async () => {
  const t = await loadTemplate(bytesOf(FILES.find((f) => f.includes("技術報告"))!));
  const cards = "<!-- card -->\n### A\n- a\n\n<!-- card -->\n### B\n- b\n\nTakeaway: 結論はこれ";
  const xmlOf = async (md: string) => {
    const deck = parseMd(`# 表紙\n\n---\n\n${md}\n\n---\n\n# 次\n\n- 終わり`);
    return (await JSZip.loadAsync(await generatePptx(deck, t))).file("ppt/slides/slide2.xml")!.async("string");
  };
  const shown = (await xmlOf(`# 3 つ\n\n${cards}`)).match(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*結論はこれ/)![0];
  expect(shown).toContain(`name="FieldNote"`);
  expect(Number(shown.match(/<a:off x="\d+" y="(\d+)"/)![1]) / 914400).toBeCloseTo(1.03, 2); // 題名のすぐ下（副題の枠の位置）
  expect((await xmlOf(`# 3 つ\n> 副題\n\n${cards}`)).match(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*結論はこれ/)![0]).toContain(`name="FieldNote"`); // #1266
});

it("本文の小見出し（###）は、PPTX でもプレビューと同じ太字", async () => {
  const t = await loadTemplate(bytesOf(FILES[0]));
  const deck = parseMd("# 表紙\n\n---\n\n# 要点\n\n### 小見出し\n- 本文\n\n---\n\n# 次\n\n- 終わり");
  const xml = await (await JSZip.loadAsync(await generatePptx(deck, t))).file("ppt/slides/slide2.xml")!.async("string");
  expect(xml).toMatch(/<a:rPr[^>]*\bb="1"[^>]*\/?>(?:(?!<\/a:r>).)*<a:t>小見出し|<a:rPr[^>]*\bb="1"[^>]*\/><a:t>小見出し/);
});

it("本文はスライドの右端の余白を越えない", () => {
  for (const p of PRESETS) for (const d of light(p)) for (const b of d.placeholders.filter((q) => q.type !== "sldNum")) expect(b.x + b.w, `${p.name} ${d.name} ${b.name}`).toBeLessThanOrEqual(SLIDE_W - 0.4);
});

describe.each(FILES.filter((f) => !f.includes("Executive")))("%s: 文の横の、枝分かれのある縦の流れ図", (file) => {
  it("箱の文字は 14pt 以上で、書いた向きのまま", async () => {
    const t = await loadTemplate(bytesOf(file));
    const slide = slideOf("- 差し戻しは 1 回で済む\n- 金額で経路が分かれる\n\n```mermaid\nflowchart TD\n  A[申請] --> B{金額は 10 万円以上か}\n  B -->|はい| C[部長の承認]\n  B -->|いいえ| D[課長の承認]\n  C --> E[経理]\n  D --> E\n```");
    const layout = findSlideLayout(t, slide, autoSelectLayout(slide, 1, 3, buildCatalog(t)))!;
    const [r] = figureRegions(slide, layout.placeholders);
    const region = figureDrawRegion(r)!;
    expect(paintedExtent(nativeDiagramSpec(r.figure)!, { omitTitle: true, useHeaderBar: false, region })!.minNamePt).toBeGreaterThanOrEqual(14 - 1e-6);
    expect(region.arranged?.direction ?? "TB").toBe("TB");
  });
});
