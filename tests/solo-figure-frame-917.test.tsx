/**
 * #917: 図だけのスライドの図が、左に帯のあるテンプレートで帯や題名に重ならない。
 * 図は本文枠に収まっていれば従来どおりスライド全体の座標で描き、はみ出すときだけ枠の中へ移す（拡大はしない）。
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { overlaySvgOptions } from "../src/components/diagram-overlay-transform";
import { loadYaml } from "../src/engine/yaml-io";
import { DiagramSpecSchema, type DiagramSpec } from "../src/engine/schema";
import { renderDiagramToSvg } from "../src/engine/svg-writer";
import { fitTransform, type Box } from "../src/engine/draw-target";
import { diagramNodeBoxes } from "../src/engine/diagram-painter";
import { diagramExtent, figureDrawRegion, soloDiagramRegion } from "../src/engine/figure-draw-region";
import { planSlideFigures } from "../src/engine/slide-figure-ooxml";
import { figureRegions } from "../src/engine/visual-placement";
import { slideMarkLayers } from "../src/engine/figure-marks-layout";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { buildCatalog } from "../src/engine/template-catalog";
import { loadTemplate, findLayout, type TemplateData } from "../src/engine/template-loader";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { parseMd } from "../src/engine/md-parser";
import type { SlideIR } from "../src/engine/slide-schema";

const ROOT = resolve(__dirname, "..");
const PIN = "Content.1Body.Single";
const fence = (kind: string, body: string) => `<!-- slide: ${PIN} -->\n# しくみ\n\n\`\`\`${kind}\n${body}\n\`\`\`\n`;
const flow = (n: number, dir = "LR") => `type: flowchart\ndirection: ${dir}\nnodes:\n${Array.from({ length: n }, (_, i) => `  - id: n${i}\n    label: 工程${i}\n`).join("")}edges:\n${Array.from({ length: n - 1 }, (_, i) => `  - from: n${i}\n    to: n${i + 1}\n`).join("")}`;
const slideOf = (md: string): SlideIR => parseMd(md).slides[0];
const spec = (yaml: string): DiagramSpec => DiagramSpecSchema.parse(loadYaml(yaml));
const inside = (b: Box, f: Box) => b.x >= f.x && b.y >= f.y && b.x + b.w <= f.x + f.w && b.y + b.h <= f.y + f.h;

let tpl: TemplateData;
let frame: Box;
beforeAll(async () => {
  tpl = await loadTemplate(readFileSync(resolve(ROOT, "public/templates/slide/セールスピッチ_Pitch_TemplateOnly.pptx")));
  const s = findLayout(tpl, PIN)!.placeholders.find((p) => p.style.w > 8 && p.style.h > 4)!.style;
  frame = { x: s.x, y: s.y, w: s.w, h: s.h };
});
const phs = () => findLayout(tpl, PIN)!.placeholders;
const preview = (slide: SlideIR) => renderToStaticMarkup(
  <SlideCard slide={slide} slideIndex={0} totalSlides={1} layout={findLayout(tpl, PIN)} masterBgColor={tpl.masterBgColor}
    masterDecorations={tpl.masterDecorations} masterStaticTexts={tpl.masterStaticTexts} scale={96} exportMode />);
const svgBody = (svg: string) => svg.slice(svg.indexOf(">") + 1, svg.lastIndexOf("</svg>"));

describe("#917 a solo diagram stays inside the body frame", () => {
  it.each([["横 4", flow(4)], ["横 6", flow(6)], ["縦 6", flow(6, "TB")]])("%s: every node is in the frame, in the PPTX plan and the preview", (_n, yaml) => {
    const slide = slideOf(fence("diagram", yaml));
    const s = spec(yaml);
    const [draw] = planSlideFigures(slide, phs()).diagrams;
    expect([...diagramNodeBoxes(s, { omitTitle: true })!.values()].every((b) => inside(b, frame))).toBe(false); // the bug's premise
    expect(draw.region).toBeDefined();
    for (const b of diagramNodeBoxes(s, { omitTitle: true, region: draw.region })!.values()) expect(inside(b, frame)).toBe(true);
    const expected = svgBody(renderDiagramToSvg(s, overlaySvgOptions(s, draw.region)));
    expect(preview(slide)).toContain(expected);
  });

  it("a native ```mermaid follows the same rule in both outputs", () => {
    const slide = slideOf(fence("mermaid", "flowchart LR\n  a[受付] --> b[審査] --> c[承認] --> d[完了] --> e[保管] --> f[廃棄]"));
    const [draw] = planSlideFigures(slide, phs()).diagrams;
    const s = spec(draw.yaml);
    for (const b of diagramNodeBoxes(s, { omitTitle: true, region: draw.region })!.values()) expect(inside(b, frame)).toBe(true);
    expect(preview(slide)).toContain(svgBody(renderDiagramToSvg(s, overlaySvgOptions(s, draw.region))));
  });

  it("marks point at the moved nodes", () => {
    const slide = slideOf(fence("diagram", flow(6)) + '\n<!-- mark: rect node=n0 "ここ" -->\n');
    const [layer] = slideMarkLayers(slide, phs());
    expect(layer.figureBox.x).toBeGreaterThanOrEqual(frame.x);
  });

  it("a figure already inside the frame keeps its full-slide coordinates (no region)", () => {
    const wide = { x: 0.3, y: 0.7, w: 12.7, h: 6.6 };
    expect(soloDiagramRegion(spec(flow(4)), wide)).toBeUndefined();
  });

  it("a figure moved into the frame is not enlarged", () => {
    const s = spec(flow(2));
    const far = { x: 7.5, y: 1, w: 5.5, h: 5.5 };
    const region = soloDiagramRegion(s, far)!;
    const e = diagramExtent(s)!;
    expect(fitTransform(e, region).scale).toBeLessThanOrEqual(1 + 1e-9);
  });

  it("no body frame on the layout → still drawn on the full slide", () => {
    const slide = slideOf(fence("diagram", flow(6)));
    const [r] = figureRegions(slide, []);
    expect(figureDrawRegion(r)).toBeUndefined();
    expect(planSlideFigures(slide, []).diagrams).toHaveLength(1);
  });

  it("the shrink diagnostic reads the size it is drawn at, once per slide", () => {
    const deck = parseMd(fence("diagram", flow(11, "TB")));
    const hits = diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts).filter((x) => x.id === "diagram-node-shrink");
    expect(hits).toHaveLength(1);
    expect(hits[0].message).toContain("枠に収めるため");
  });
});

describe("#917 diagramExtent is what the painter fits (R8)", () => {
  const all = readdirSync(resolve(ROOT, "samples")).filter((f) => f.endsWith(".md")).flatMap((f) =>
    [...readFileSync(resolve(ROOT, "samples", f), "utf8").matchAll(/```diagram\n([\s\S]*?)```/g)].flatMap((m, i) => {
      const r = DiagramSpecSchema.safeParse(loadYaml(m[1]));
      return r.success ? [[`${f}#${i + 1} ${r.data.type}`, r.data] as const] : [];
    }).concat([...readFileSync(resolve(ROOT, "samples", f), "utf8").matchAll(/```mermaid\n([\s\S]*?)```/g)].flatMap((m, i) => {
      const s = mermaidToDiagramSpec(m[1]);
      return s ? [[`${f} mermaid#${i + 1} ${s.type}`, s] as const] : [];
    })));
  const REGION = { x: 3.45, y: 1.05, w: 9.41, h: 5.49 };
  const PIE_REGION = { x: 0.6, y: 1.4, w: 12.1, h: 4.9 }; // #964: a pie keeps its full-slide layout only where that stays ≥ 9pt

  it("the samples cover every diagram type with its own layout engine", () => {
    const types = new Set(all.map(([, s]) => s.type));
    for (const t of ["sequence", "timeline", "quadrant", "pie", "gantt", "journey", "xychart", "radar", "kpi"]) expect(types).toContain(t);
  });

  it.each(all.filter(([, s]) => !["sequence", "kpi", "xychart", "radar"].includes(s.type)))("%s", (_n, s) => {
    // sequence / kpi / xychart / radar (#918) re-lay themselves out for a region (layoutFit), so their fitted bounds differ by design.
    const region = s.type === "pie" ? PIE_REGION : REGION;
    const byRegion = renderDiagramToSvg(s, { transparent: true, omitTitle: true, region });
    expect(renderDiagramToSvg(s, { transparent: true, omitTitle: true, transform: fitTransform(diagramExtent(s)!, region) })).toBe(byRegion);
  });
});
