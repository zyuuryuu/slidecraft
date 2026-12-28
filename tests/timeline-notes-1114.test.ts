/**
 * timeline-notes-1114.test.ts — a period's `sublabel` and the name of its group are drawn; every field and example of the
 * AI guide exists in the schema, and every text in an example is drawn (#1114).
 */
import { describe, it, expect } from "vitest";
import { DiagramSpecSchema, type DiagramSpec } from "../src/engine/schema";
import { VALID_TYPES } from "../src/engine/schema-constants";
import { DIAGRAM_TYPES } from "../src/engine/diagram-type-prompts";
import { diagnoseJson } from "../src/engine/schema-diagnostics";
import { canSerializeToMermaid, diagramSpecToMermaid } from "../src/engine/diagram-serialize";
import { renderDiagramToSvg } from "../src/engine/svg-writer";

const timeline = (more: object): DiagramSpec => DiagramSpecSchema.parse({ type: "timeline", ...more });
const shown = (s: DiagramSpec): string => renderDiagramToSvg(s, {}).replace(/<[^>]*>/g, "").replace(/\s/g, "");

describe("timeline: what is written is drawn", () => {
  it("a sublabel is a card; with events it comes first", () => {
    const s = timeline({ nodes: [{ id: "a", label: "1月", sublabel: "消えない文" }, { id: "b", label: "2月", sublabel: "説明", attributes: ["出来事"] }] });
    expect(shown(s)).toContain("消えない文");
    expect(shown(s)).toMatch(/説明.*出来事/);
  });

  it("a sublabel looks like a single event, and an empty one changes nothing", () => {
    const at = (node: object) => renderDiagramToSvg(timeline({ nodes: [{ id: "a", label: "1月", ...node }, { id: "b", label: "2月", attributes: ["x"] }] }), {});
    expect(at({ sublabel: "創業" })).toBe(at({ attributes: ["創業"] }));
    expect(at({ sublabel: " " })).toBe(at({}));
  });

  it("the band shows the group's name, or `group` itself when no such group is declared", () => {
    const nodes = [{ id: "a", label: "1月", group: "g1" }, { id: "b", label: "2月", group: "第2期" }];
    const s = timeline({ groups: [{ id: "g1", label: "第1期" }], nodes });
    expect(shown(s)).toContain("第1期");
    expect(shown(s)).toContain("第2期");
    expect(shown(s)).not.toContain("g1");
    expect(diagramSpecToMermaid(s)).toContain("section 第1期");
  });

  it("is not turned into Mermaid, which has no place for a sublabel", () => {
    expect(canSerializeToMermaid(timeline({ nodes: [{ id: "a", label: "1月", sublabel: "文" }] }))).toBe(false);
    expect(canSerializeToMermaid(timeline({ nodes: [{ id: "a", label: "1月", attributes: ["文"] }] }))).toBe(true);
  });
});

describe("the AI guide agrees with the schema and the painter (R8)", () => {
  const examples = VALID_TYPES.flatMap((type) => [...DIAGRAM_TYPES[type].shape.matchAll(/^Example[^{]*(\{.*\})$/gm)].map((m) => [type, m[1]] as const));

  it("covers the fields the figures can show", () => {
    const has = (type: keyof typeof DIAGRAM_TYPES, ...fields: string[]) => fields.forEach((f) => expect(DIAGRAM_TYPES[type].shape, `${type} ${f}`).toContain(`"${f}"`));
    has("flowchart", "lanes", "lane", "groups", "group", "parent", "sublabel");
    has("network", "groups", "group", "parent");
    has("orgchart", "sublabel");
    has("timeline", "attributes", "sublabel", "group");
    expect(new Set(examples.map(([t]) => t)).size).toBe(VALID_TYPES.length);
  });

  it.each(examples)("%s: %s", (type, json) => {
    expect(diagnoseJson(json)).toEqual([]);
    const s = DiagramSpecSchema.parse(JSON.parse(json));
    expect(s.type).toBe(type);
    const svg = shown(s);
    const texts = [...s.nodes.flatMap((n) => [n.label, n.sublabel, ...(n.attributes ?? [])]), ...s.edges.map((e) => e.label), ...s.lanes.map((l) => l.label), ...s.groups.map((g) => g.label)];
    for (const t of texts) if (t) expect(svg, t).toContain(t.replace(/\s/g, ""));
  });
});
