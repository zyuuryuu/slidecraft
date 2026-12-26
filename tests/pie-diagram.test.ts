/**
 * pie-diagram.test.ts — Native pie charts (Mermaid pie → DiagramSpec → editable
 * PPTX shapes). Slices are nodes (label + value), drawn as native wedges
 * (DrawTarget.wedge → PPTX `pie` shape + preview SVG path), with a legend.
 */
import { describe, it, expect } from "vitest";
import { DiagramSpecSchema } from "../src/engine/schema";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { diagramSpecToMermaid, canSerializeToMermaid } from "../src/engine/diagram-serialize";
import { renderDiagramToSvg } from "../src/engine/svg-writer";
import { parseMd } from "../src/engine/md-parser";
import { PIE_COLORS, pieLabelInk } from "../src/engine/diagram-pie";
import { midnightExecutive } from "../src/engine/theme";
import { contrastRatio } from "../src/engine/layout-block-paint";
import * as yaml from "js-yaml";

const MMD = `pie title ペット
  "犬" : 386
  "猫" : 85
  "鳥" : 29`;

describe("Mermaid pie parser", () => {
  it("parses the title and slices (label + value)", () => {
    const spec = mermaidToDiagramSpec(MMD)!;
    expect(spec.type).toBe("pie");
    expect(spec.title).toBe("ペット");
    expect(spec.nodes.map((n) => [n.label, n.value])).toEqual([["犬", 386], ["猫", 85], ["鳥", 29]]);
  });

  it("graduates to .diagram and preserves slice values through serialization", () => {
    const s = parseMd("# 円\n\n```mermaid\n" + MMD + "\n```\n").slides[0];
    expect(s.diagram).toBeDefined();
    expect(s.mermaidBlock).toBeUndefined();
    const spec = DiagramSpecSchema.parse(yaml.load(s.diagram!.yaml));
    expect(spec.nodes.find((n) => n.label === "犬")?.value).toBe(386);
  });
});

describe("pie rendering", () => {
  it("renders wedges + legend + % labels as native shapes", () => {
    const svg = renderDiagramToSvg(mermaidToDiagramSpec(MMD)!, {});
    expect(svg).toContain("犬"); // legend label
    expect((svg.match(/<path/g) ?? []).length).toBeGreaterThanOrEqual(3); // 3 wedges
    expect(svg).toMatch(/%/); // a percentage label
  });
});

describe("#923 the % on a slice reads on that slice's colour", () => {
  it("every PIE_COLORS entry: at least 3:1, and never worse than white", () => {
    const theme = midnightExecutive();
    for (const c of PIE_COLORS) {
      const ratio = contrastRatio(pieLabelInk(c, theme), c);
      expect(ratio, c).toBeGreaterThanOrEqual(3);
      expect(ratio, c).toBeGreaterThanOrEqual(contrastRatio("#FFFFFF", c));
    }
    expect(pieLabelInk("#8B5CF6", theme)).toBe("#FFFFFF"); // white reads better here: unchanged
    expect(pieLabelInk("#06B6D4", theme)).toBe("#1E293B");
  });

  it("the painter draws each % with that ink", () => {
    const nodes = PIE_COLORS.map((_, i) => ({ id: `n${i}`, label: `L${i}`, value: 10 }));
    const spec = DiagramSpecSchema.parse({ type: "pie", direction: "TB", nodes, edges: [] });
    const svg = renderDiagramToSvg(spec, {});
    const inks = [...svg.matchAll(/<tspan[^>]*? fill="(#[0-9A-Fa-f]{6})"[^>]*>10%/g)].map((m) => m[1].toUpperCase());
    expect(inks).toEqual(PIE_COLORS.map((c) => pieLabelInk(c, midnightExecutive())));
  });
});

describe("pie round-trips through Mermaid", () => {
  it("spec → Mermaid → spec preserves title and slices", () => {
    const spec1 = mermaidToDiagramSpec(MMD)!;
    expect(canSerializeToMermaid(spec1)).toBe(true);
    const spec2 = mermaidToDiagramSpec(diagramSpecToMermaid(spec1))!;
    expect(spec2.title).toBe(spec1.title);
    expect(spec2.nodes).toEqual(spec1.nodes);
  });
});
