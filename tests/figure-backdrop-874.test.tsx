/**
 * #874: 暗い地のテンプレートで、図の「地の上に直接置く文字」（軸名・凡例・矢印のラベルなど）が背景に溶けない。
 * 図の後ろの色（figureBackdrop）を書き出しとプレビューが同じ判定で読む。明るい地では従来のテーマのまま。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { overlaySvgOptions } from "../src/components/diagram-overlay-transform";
import { figureBackdrop, figureTheme } from "../src/engine/figure-backdrop";
import { generatePptx } from "../src/engine/placeholder-filler";
import { planSlideFigures } from "../src/engine/slide-figure-ooxml";
import { renderDiagramToSvg } from "../src/engine/svg-writer";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { midnightExecutive } from "../src/engine/theme";
import { contrastRatio } from "../src/engine/layout-block-paint";
import { diagramFontsFor } from "../src/engine/diagram-fonts";
import { loadTemplate, findLayout, type TemplateData } from "../src/engine/template-loader";
import { parseMd } from "../src/engine/md-parser";
import { extractDeck } from "../scripts/visual-check/lib/pptx-structure.mjs";
import { lowContrast } from "../scripts/visual-check/lib/pptx-checks.mjs";

const ROOT = resolve(__dirname, "..");
const DIR = resolve(ROOT, "public/templates/slide");
const load = (f: string) => loadTemplate(readFileSync(resolve(DIR, f)));
const EXECUTIVE = "エグゼクティブ_Executive_TemplateOnly.pptx";
const PIN = "Content.1Body.Single";
const slide = (kind: string, body: string) => `<!-- slide: ${PIN} -->\n# 図\n\n\`\`\`${kind}\n${body.trim()}\n\`\`\`\n`;
const FIGURES: Record<string, string> = {
  flowchart: slide("mermaid", "flowchart LR\n  a[受付] -->|取込| b[審査]\n  b -->|承認| c[完了]"),
  xychart: slide("mermaid", 'xychart-beta\n  title "売上"\n  x-axis [Q1, Q2]\n  y-axis "億円" 0 --> 10\n  bar [3, 5]\n  line [2, 6]'),
  radar: slide("diagram", "type: radar\ntitle: 評価\nradar:\n  max: 5\n  axes: [品質, 価格, 速度]\n  series:\n    - name: 自社\n      values: [3, 4, 5]\n    - name: 他社\n      values: [4, 2, 3]\nnodes: []\nedges: []"),
  pie: slide("mermaid", 'pie\n  "A" : 40\n  "B" : 60'),
  sequence: slide("mermaid", "sequenceDiagram\n  A->>B: 依頼\n  B-->>A: 応答"),
  timeline: slide("mermaid", "timeline\n  2024 : 開始\n  2025 : 拡大"),
  gantt: slide("mermaid", "gantt\n  dateFormat YYYY-MM-DD\n  section 準備\n  調査 :a1, 2026-01-01, 10d\n  設計 :after a1, 5d"),
  lanes: slide("diagram", "type: flowchart\ndirection: LR\nlanes:\n  - id: l1\n    label: 営業\n  - id: l2\n    label: 開発\nnodes:\n  - id: a\n    label: 受付\n    lane: l1\n  - id: b\n    label: 実装\n    lane: l2\nedges:\n  - from: a\n    to: b\n    label: 依頼"),
  "light group": slide("diagram", "type: flowchart\ndirection: LR\ngroups:\n  - id: g\n    label: 社内\n    style:\n      fill: \"#F8FAFC\"\n      border: \"#334155\"\nnodes:\n  - id: a\n    label: 受付\n    group: g\n  - id: b\n    label: 実装\n    group: g\nedges:\n  - from: a\n    to: b\n    label: 依頼"),
};
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx"));

describe("#874 text a figure draws on the page stays readable", () => {
  it.each(Object.entries(FIGURES))("Executive, PPTX: %s has no low-contrast text", async (name, md) => {
    const tpl = await load(EXECUTIVE);
    const deck = extractDeck(new Uint8Array(await generatePptx(parseMd(md), tpl)));
    // The checker skips gradient fills (this template's page and panel), so state the colour behind the figure:
    // the lightest one there, the top of the panel's gradient.
    const panel = findLayout(tpl, PIN)!.decorations.find((d) => d.w > 8 && d.h > 4)!;
    Object.assign(deck.slides[0], { decorations: [], background: panel.color });
    expect(deck.slides[0].shapes.filter((s: { text?: string }) => s.text).length).toBeGreaterThan(1);
    // A pie's "60%" sits on its slice, not on the page: its ink depends on the slice colour alone.
    const onPage = lowContrast(deck.slides[0]).filter((x: { s: { text: string } }) => !(name === "pie" && /^\d+%$/.test(x.s.text)));
    expect(onPage.map((x: { s: { text: string }; ratio: number }) => `${x.s.text} ${x.ratio.toFixed(2)}`)).toEqual([]);
  });

  it.each(FILES)("%s: the preview paints every figure with the export's theme", async (file) => {
    const tpl = await load(file);
    const layout = findLayout(tpl, PIN)!;
    for (const md of Object.values(FIGURES)) {
      const sl = parseMd(md).slides[0];
      const [d] = planSlideFigures(sl, layout.placeholders).diagrams;
      const html = renderToStaticMarkup(
        <SlideCard slide={sl} slideIndex={0} totalSlides={1} layout={layout} masterBgColor={tpl.masterBgColor} masterBackgroundGradient={tpl.masterBackgroundGradient}
          masterDecorations={tpl.masterDecorations} masterStaticTexts={tpl.masterStaticTexts} themeFonts={tpl.themeFonts} scale={96} exportMode />);
      const backdrop = figureBackdrop(tpl, layout, d.frame);
      const spec = parseDiagramYaml(d.yaml)!;
      const fonts = diagramFontsFor(tpl.themeFonts);
      const opts = spec.type === "sequence" ? { transparent: true, omitTitle: true, region: d.region, fonts, theme: figureTheme(backdrop) } : overlaySvgOptions(spec, d.region, fonts, spec, backdrop);
      const svg = renderDiagramToSvg(spec, opts);
      expect(html).toContain(svg.slice(svg.indexOf(">") + 1, svg.lastIndexOf("</svg>")));
      if (file === EXECUTIVE) expect(figureTheme(backdrop).diagram_style.slide_bg).toBe(backdrop);
      else expect(figureTheme(backdrop)).toEqual(midnightExecutive()); // light pages: as before
    }
  });

  it("the native chart form takes the same ink", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(await generatePptx(parseMd(FIGURES.xychart), await load(EXECUTIVE), undefined, { charts: "native" }));
    const xml = await zip.file("ppt/charts/chart1.xml")!.async("string");
    expect(xml).not.toContain(midnightExecutive().palette.dark_text);
  });
});

describe("#874 figureBackdrop / figureTheme", () => {
  const page = { masterBgColor: "FFFFFF" };
  const box = { x: 1, y: 2, w: 10, h: 4 };
  const layout = (o: object) => ({ decorations: [], ...o }) as unknown as TemplateData["layouts"][number];

  it("layout background over master background; a gradient is averaged", () => {
    expect(figureBackdrop(page, undefined, box)).toBe("#FFFFFF");
    expect(figureBackdrop(page, layout({ background: "101010" }), box)).toBe("#101010");
    expect(figureBackdrop(page, layout({ background: "101010", backgroundGradient: "linear-gradient(180deg, #101010 0%, #303030 100%)" }), box)).toBe("#202020");
  });

  it("a panel under the figure wins over the page; a small ornament does not", () => {
    const panel = { x: 0.5, y: 1.5, w: 11, h: 5, color: "FAFAFA" };
    const dot = { x: 5.5, y: 3.5, w: 1, h: 1, color: "FF0000" };
    expect(figureBackdrop(page, layout({ background: "101010", decorations: [panel, dot] }), box)).toBe("#FAFAFA");
  });

  it("a picture behind the figure is unknown → the default theme", () => {
    expect(figureBackdrop(page, layout({ backgroundImage: "data:image/png;base64,AA==" }), box)).toBeUndefined();
    expect(figureBackdrop(page, layout({ background: "101010" }), box, { x: 0, y: 0, w: 13.33, h: 7.5 })).toBeUndefined();
    expect(figureTheme(undefined)).toEqual(midnightExecutive());
  });

  it("a light backdrop leaves the default theme untouched; on any grey the chosen ink is the better of the two", () => {
    expect(figureTheme("#FBF8F3")).toEqual(midnightExecutive());
    for (let v = 0; v < 256; v += 5) {
      const bg = `#${v.toString(16).padStart(2, "0").repeat(3)}`;
      const white = figureTheme(bg).diagram_style.slide_bg === bg;
      expect(white).toBe(contrastRatio("#FFFFFF", bg) > contrastRatio("#1E293B", bg));
    }
  });
});
