/**
 * figure-arrange-1097.test.ts — #1097: a flowchart that would be too small to read in its place is arranged anew (other
 * box shapes, or the other direction). Measured on all bundled templates as the export places it, alone and beside text.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { DiagramSpecSchema, type DiagramSpec } from "../src/engine/schema";
import { loadYaml } from "../src/engine/yaml-io";
import { parseMd } from "../src/engine/md-parser";
import { arrangedSpec, FIT_PAD, type Box, type FigureBox } from "../src/engine/draw-target";
import { diagramNodeBoxes } from "../src/engine/diagram-painter";
import { paintedExtent } from "../src/engine/figure-painted-extent";
import { arrangedIn, cappedDiagramRegion } from "../src/engine/figure-draw-region";
import { diagramNodeShrink } from "../src/engine/diagram-node-shrink";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { renderDiagramToSvg } from "../src/engine/svg-writer";
import { overlaySvgOptions } from "../src/components/diagram-overlay-transform";
import { planSlideFigures } from "../src/engine/slide-figure-ooxml";
import { arrangedLayout } from "../src/engine/body-arrange-layout";
import { autoSelectLayout, findLayout, loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";

const steps = (n: number, direction: string) =>
  `flowchart ${direction}\n` + Array.from({ length: n - 1 }, (_, i) => ` N${i}[工程${i + 1}の作業] -->|受け渡し| N${i + 1}[工程${i + 2}の作業]`).join("\n");
const REVIEW = "flowchart LR\n subgraph core[コア]\n A[受付] --> B[審査]\n end\n subgraph data[データ]\n C[(台帳)]\n end\n B -->|登録| C\n B --> D{承認?}\n D -->|はい| E[完了]\n D -->|いいえ| A";
const COLUMN: FigureBox = { x: 6.9, y: 1.6, w: 5.5, h: 4.7, textPt: 18 };
const spec = (mermaid: string): DiagramSpec => mermaidToDiagramSpec(mermaid)!;
const sizes = (s: DiagramSpec, region?: FigureBox) => paintedExtent(s, { omitTitle: true, useHeaderBar: false, region })!;

const DIR = resolve(__dirname, "../public/templates/slide");
const templates: { name: string; tpl: TemplateData }[] = [];
beforeAll(async () => {
  for (const f of readdirSync(DIR).filter((x) => x.endsWith(".pptx"))) templates.push({ name: f, tpl: await loadTemplate(readFileSync(resolve(DIR, f))) });
});
function placed(tpl: TemplateData, body: string, mermaid: string): { spec: DiagramSpec; region?: FigureBox } {
  const slide = parseMd(`# 表紙\n\n---\n\n# 図\n\n${body}\n\n\`\`\`mermaid\n${mermaid}\n\`\`\`\n\n---\n\n# 終わり`).slides[1];
  const layout = arrangedLayout(slide, findLayout(tpl, autoSelectLayout(slide, 1, 3, buildCatalog(tpl)))!);
  const [fig] = planSlideFigures(slide, layout.placeholders).diagrams;
  return { spec: DiagramSpecSchema.parse(loadYaml(fig.yaml)), region: fig.region };
}
const BESIDE = "- 売上は前年を上回った\n- 新規の顧客が増えた\n- 解約は減っている";

describe("#1097 flowcharts are readable where they are placed", () => {
  it.each([["4 steps LR", steps(4, "LR")], ["7 steps LR", steps(7, "LR")], ["4 steps TB", steps(4, "TB")], ["7 steps TB", steps(7, "TB")]])(
    "%s: every text is 10pt or more on every template, alone and beside text, on the slide, boxes apart", (_n, mermaid) => {
      for (const { name, tpl } of templates) for (const body of ["", BESIDE]) {
        const at = `${name} ${body ? "beside" : "alone"}`;
        const { spec: s, region } = placed(tpl, body, mermaid);
        const e = sizes(s, region);
        expect(e.minFontPt, at).toBeGreaterThanOrEqual(10);
        expect(e.minX >= 0 && e.minY >= 0 && e.maxX <= 13.34 && e.maxY <= 7.51, at).toBe(true);
        const boxes = [...diagramNodeBoxes(s, { omitTitle: true, region })!.values()];
        const apart = (a: Box, b: Box) => Math.max(a.x - b.x - b.w, b.x - a.x - a.w, a.y - b.y - b.h, b.y - a.y - a.h);
        for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) expect(apart(a, b), at).toBeGreaterThan(0.17);
      }
    }, 20_000); // tries every arrangement on all templates: 1.5 s alone, over 5 s on a busy runner

  it("a branching flow with groups in a half-slide column: names 14pt, nothing under 10pt, all inside the column", () => {
    const s = spec(REVIEW);
    const region = arrangedIn(s, COLUMN);
    const before = sizes(s, COLUMN), after = sizes(s, region);
    expect(before.minFontPt).toBeLessThan(10);
    expect(after.minFontPt).toBeGreaterThanOrEqual(10);
    expect(after.maxFontPt).toBeGreaterThanOrEqual(14);
    expect(after.minX).toBeGreaterThanOrEqual(COLUMN.x - 0.05);
    expect(after.maxX).toBeLessThanOrEqual(COLUMN.x + COLUMN.w + 0.05);
  });
});

describe("#1097 what is not arranged anew", () => {
  const free = spec(steps(7, "LR"));
  it("a figure that reads well as written", () => expect(arrangedIn(spec("flowchart TB\n A[受付] --> B[審査] --> C[完了]"), COLUMN)).toEqual(COLUMN));
  it.each<[string, Partial<DiagramSpec>]>([
    ["a layout the author wrote", { layout: { ...free.layout, node_width: 2.4 } }],
    ["a node the author moved", { nodes: free.nodes.map((n, i) => (i ? n : { ...n, override: { x: 1 } })) }],
  ])("%s", (_n, own) => {
    expect(arrangedIn(free, COLUMN).arranged).toBeDefined();
    expect(arrangedIn({ ...free, ...own }, COLUMN)).toEqual(COLUMN);
  });
});

describe("#1097 every reader of a figure's box sees the same arrangement (R8)", () => {
  const s = spec(steps(7, "LR"));
  const region = arrangedIn(s, COLUMN);

  it("the preview's overlay draws what the export draws", () => {
    const drawn = arrangedSpec(s, region); // what the overlay works on
    expect(renderDiagramToSvg(drawn, overlaySvgOptions(drawn, region))).toBe(renderDiagramToSvg(s, { transparent: true, omitTitle: true, region }));
  });

  it("the arrangement written into the figure (what dragging a node saves) draws it at the same place", () => {
    const saved = arrangedSpec(s, region);
    const box = { x: region.x, y: region.y, w: region.w, h: region.h, textPt: region.textPt };
    expect(diagramNodeBoxes(saved, { omitTitle: true, region: box })).toEqual(diagramNodeBoxes(s, { omitTitle: true, region }));
  });

  it("the diagnostics judge the arranged figure", () => {
    expect(diagramNodeShrink(s, COLUMN)).toBeDefined();
    expect(diagramNodeShrink(s, region)).toBeUndefined();
    const { tpl } = templates[0];
    const deck = parseMd(`# 表紙\n\n---\n\n# 図\n\n${BESIDE}\n\n\`\`\`mermaid\n${steps(7, "LR")}\n\`\`\`\n\n---\n\n# 終わり`);
    expect(diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts).filter((i) => i.id === "diagram-node-shrink")).toEqual([]);
  });

  it("the frame below a text is as high as the arranged figure needs, and the figure fills it", () => {
    const frame = { x: 1, y: 3, w: 9.4, h: 3 };
    const c = cappedDiagramRegion(s, frame, 18)!;
    expect(c.region.h).toBeCloseTo(c.paintedH, 6);
    const e = sizes(s, arrangedIn(s, { x: c.region.x, y: c.region.y, w: c.region.w, h: c.region.h, textPt: 18 }));
    expect(e.maxY - e.minY).toBeGreaterThan(c.region.h - 2 * FIT_PAD - 0.01);
    expect(e.minY).toBeGreaterThanOrEqual(c.region.y - 0.05);
    expect(e.maxY).toBeLessThanOrEqual(c.region.y + c.region.h + 0.05);
  });
});

describe("#1098 the line back to an earlier step stays near the figure", () => {
  it.each(["LR", "TB"])("%s: on the slide on every template", (direction) => {
    for (const { name, tpl } of templates) {
      const { spec: s, region } = placed(tpl, "", `flowchart ${direction}\n A[受付] --> B[審査] --> C{承認?} -->|はい| D[完了]\n C -->|いいえ| A`);
      const e = sizes(s, region);
      expect(e.maxY, name).toBeLessThanOrEqual(7.5);
      expect(e.maxX, name).toBeLessThanOrEqual(13.34);
    }
  });
});
