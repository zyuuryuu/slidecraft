/** #1341: the colours, widths, dashes and heads a Mermaid flowchart asks for are drawn, and survive every way of writing it. */
import { describe, it, expect } from "vitest";
import { mermaidToDiagramSpec, diagramSpecToMermaid, diagramSpecToYaml } from "../src/engine/mermaid-to-diagram";
import { DiagramSpecSchema, type DiagramSpec } from "../src/engine/schema";
import { loadYaml } from "../src/engine/yaml-io";
import { cssHex } from "../src/engine/mermaid-flow-style";
import { resolveNodeStyle } from "../src/engine/diagram-node-style";
import { renderDiagramToSvg } from "../src/engine/svg-writer";

const read = (...lines: string[]): DiagramSpec => mermaidToDiagramSpec(["flowchart LR", ...lines].join("\n"))!;
const node = (s: DiagramSpec, id: string) => s.nodes.find((n) => n.id === id)!;

const STYLED = read(
  "subgraph core[中核]", "A[受付]:::hot --> B[審査]", "end",
  "B ==> C[完了]", "C -.- D[記録]", "D --- A",
  "classDef hot fill:#f96,stroke:rgb(51, 0, 0),stroke-width:3px,color:black;",
  "classDef calm fill:lightblue,stroke-dasharray: 5 5",
  "class B,C calm", "style C fill:#102030,font-weight:normal",
  "style core fill:#EEF2FF,stroke:#3366CC", "linkStyle 0,3 stroke:red,stroke-width:4px",
);

describe("#1341 what a Mermaid flowchart says about its look", () => {
  it("classDef with ::: and class, and style on top of them", () => {
    expect(node(STYLED, "A").style).toMatchObject({ fill: "#FF9966", border: "#330000", border_width: 3, font_color: "#000000" });
    expect(node(STYLED, "B").style).toMatchObject({ fill: "#ADD8E6", border_dash: true });
    expect(node(STYLED, "C").style).toMatchObject({ fill: "#102030", border_dash: true, font_bold: false });
    expect(node(STYLED, "D").style).toBeUndefined();
  });
  it("classDef default is for every box", () => {
    const s = read("A --> B", "classDef default fill:#112233", "style B fill:#445566");
    expect(s.nodes.map((n) => n.style?.fill)).toEqual(["#112233", "#445566"]);
  });
  it("a frame, and lines by number and by default", () => {
    expect(STYLED.groups[0].style).toMatchObject({ fill: "#EEF2FF", border: "#3366CC" });
    expect(STYLED.edges[0].style).toMatchObject({ color: "#FF0000", width: 4, arrow: true });
    const s = read("A --> B --> C", "linkStyle default stroke:#00f", "linkStyle 1 stroke:#0f0");
    expect(s.edges.map((e) => e.style?.color)).toEqual(["#0000FF", "#00FF00"]);
  });
  it("==> is thicker, --- and -.- have no head", () => {
    expect(STYLED.edges[1].style!.width).toBeGreaterThan(2);
    expect(STYLED.edges[2].style).toMatchObject({ dash: true, arrow: false });
    expect(STYLED.edges[3].style).toMatchObject({ dash: false, arrow: false });
  });
  it("a figure without any of it has no styles", () => {
    const s = read("A --> B", "%% note", 'click A "https://example.com"');
    expect([...s.nodes, ...s.edges].every((x) => x.style === undefined)).toBe(true);
  });
  it.each([["#abc", "#AABBCC"], ["#aabbcc80", "#AABBCC"], ["Orange", "#FFA500"], ["rgba(1,2,3,.5)", "#010203"], ["none", undefined], ["constructor", undefined]])("the colour %s", (from, to) => expect(cssHex(from)).toBe(to));

  it("is in the drawing", () => {
    const svg = renderDiagramToSvg(STYLED, { transparent: true });
    for (const c of ["#FF9966", "#330000", "#ADD8E6", "#EEF2FF", "#3366CC", "#FF0000"]) expect(svg, c).toContain(c);
  });
  it("text without a colour can be read on a light fill, in Mermaid and in YAML", () => {
    const ink = (fill: string, font_color?: string) => resolveNodeStyle(STYLED, DiagramSpecSchema.parse({ type: "flowchart", nodes: [{ id: "x", label: "x", style: { fill, font_color } }], edges: [] }).nodes[0]).font_color;
    expect(ink("#ADD8E6")).toBe("#1E293B");
    expect(ink("#102030")).toBe("#FFFFFF");
    expect(ink("#ADD8E6", "#AA0000")).toBe("#AA0000");
  });
});

describe("#1341 writing the figure keeps its look", () => {
  const looks = (s: DiagramSpec) => ({ direction: s.direction, nodes: s.nodes.map((n) => [n.id, resolveNodeStyle(s, n)] as const).sort(([a], [b]) => (a < b ? -1 : 1)), edges: s.edges.map((e) => e.style ?? null), groups: s.groups });
  it("as YAML", () => expect(looks(DiagramSpecSchema.parse(loadYaml(diagramSpecToYaml(STYLED))))).toEqual(looks(STYLED)));
  it("as Mermaid", () => expect(looks(mermaidToDiagramSpec(diagramSpecToMermaid(STYLED))!)).toEqual(looks(STYLED)));
  it("YAML with a class → YAML and Mermaid", () => {
    const s = DiagramSpecSchema.parse({ type: "flowchart", classDefs: { hot: { fill: "#AA0000" } }, nodes: [{ id: "a", label: "A", class: "hot" }, { id: "b", label: "B" }], edges: [{ from: "a", to: "b", style: { color: "#00AA00", arrow: false } }] });
    expect(looks(DiagramSpecSchema.parse(loadYaml(diagramSpecToYaml(s))))).toEqual(looks(s));
    expect(node(mermaidToDiagramSpec(diagramSpecToMermaid(s))!, "a").style!.fill).toBe("#AA0000");
  });
  it.each(["LR", "RL", "BT", "TB"])("the direction %s", (d) => expect(mermaidToDiagramSpec(diagramSpecToMermaid({ ...STYLED, direction: d as "LR" }))!.direction).toBe(d));
});
