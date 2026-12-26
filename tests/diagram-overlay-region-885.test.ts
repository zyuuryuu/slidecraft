/**
 * #885: 本文の横（region）に置いた ```diagram を、プレビューの overlay と PPTX の書き出しが同じ位置・大きさで描く。
 *
 * 書き出しは paintDiagram に region を渡して描く（slide-figure-ooxml）。プレビューの overlay は drag 中に倍率が
 * 揺れないよう固定の transform を渡すが、その transform をノードの位置から作っていたため、ノードを持たない図
 * （kpi・pie・radar・timeline など「第 2 エンジン」）では恒等変換になり、スライド全幅に描かれていた。
 * ここでは samples/ の全 ```diagram について、overlay の描画オプションで描いた SVG が region で描いた SVG と
 * 一致すること（＝書き出しと同じ配置）を確かめる（R8 の一致テスト）。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { loadYaml } from "../src/engine/yaml-io";
import { DiagramSpecSchema, type DiagramSpec } from "../src/engine/schema";
import { renderDiagramToSvg } from "../src/engine/svg-writer";
import { overlaySvgOptions } from "../src/components/diagram-overlay-transform";

const SAMPLES = resolve(__dirname, "../samples");
const specs: { name: string; spec: DiagramSpec }[] = [];
for (const f of readdirSync(SAMPLES).filter((n) => n.endsWith(".md"))) {
  const md = readFileSync(resolve(SAMPLES, f), "utf8");
  let i = 0;
  for (const m of md.matchAll(/```diagram\n([\s\S]*?)```/g)) {
    const r = DiagramSpecSchema.safeParse(loadYaml(m[1]));
    if (r.success && r.data.type !== "sequence") specs.push({ name: `${f}#${++i} ${r.data.type}`, spec: r.data }); // sequence: own overlay
  }
}
// #930: types whose content IS a list of nodes, yet are not box-and-arrow diagrams (the samples write them as ```mermaid).
const withNodes = ["pie", "timeline", "journey"].map((type) => {
  const nodes = [30, 50, 20].map((value, i) => ({ id: `n${i}`, label: `項目${i}`, value }));
  return { name: `${type} with nodes (#930)`, spec: DiagramSpecSchema.parse({ type, nodes }) };
});
const REGION = { x: 6.9, y: 1.7, w: 5.85, h: 5.0 }; // the right column of a text+figure slide

describe("#885 preview overlay draws a region diagram where the export does", () => {
  it("the samples cover node-less diagram types (kpi) and node-edge ones", () => {
    const types = new Set(specs.map((s) => s.spec.type));
    expect(types.has("kpi")).toBe(true);
    expect(specs.some((s) => s.spec.nodes.length > 0)).toBe(true);
  });

  it.each([...specs, ...withNodes].map((s) => [s.name, s.spec] as const))("%s", (_name, spec) => {
    const exported = renderDiagramToSvg(spec, { transparent: true, omitTitle: true, region: REGION });
    expect(renderDiagramToSvg(spec, overlaySvgOptions(spec, REGION))).toBe(exported);
  });
});
