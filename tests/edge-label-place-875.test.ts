/**
 * edge-label-place-875.test.ts — #875 / #931: the labels of a node-edge figure.
 *  - An edge label's box holds its text (it was `chars × 0.08in`, so 「HTTPS」 broke into three lines in PowerPoint).
 *  - A label keeps clear of node boxes, lines, group names and other labels, also where the gap is narrower than it.
 *  - Preview (SVG) and PPTX agree on alignment and on the lines of every text (R8).
 */
import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import type { DiagramSpec } from "../src/engine/schema";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { diagramNodeBoxes, paintDiagram, type Box, type DrawTarget, type TextOpts, type TextRun } from "../src/engine/diagram-painter";
import { estTextWidth } from "../src/engine/draw-target";
import { placeEdgeLabels } from "../src/engine/edge-label-place";
import { renderDiagramToSvg } from "../src/engine/svg-writer";
import { renderToBuffer } from "../src/engine/pptx-writer";

const spec = (src: string): DiagramSpec => {
  const s = mermaidToDiagramSpec(src);
  if (!s) throw new Error("fixture does not parse");
  return s;
};

const chain = (dir: string): string => `flowchart ${dir}\n${[..."ABCDEFGH"].map((c, i, a) => `${c}[工程${c}] -->|引き渡し${i}| ${a[i + 1] ?? "I"}[工程${a[i + 1] ?? "I"}]`).join("\n")}`;

const FIGURES: Record<string, string> = {
  "short labels, TB": "flowchart TD\nA[利用者] -->|HTTPS| B[Web]\nB -->|取込| C[(DB)]\nC -->|承認依頼| D[課長]",
  "short labels, LR": "flowchart LR\nA[受付] -->|承認依頼| B[審査]\nB -->|差し戻し| A\nB -->|OK| C[完了]",
  "labels wider than the gap": "flowchart LR\nA[注文] -->|在庫が足りないときは仕入れ先へ連絡する| B[仕入]\nB -->|HTTPS request with token| C[API]",
  "branch and merge": "flowchart TD\nA[申請] --> B{金額判定}\nB -->|10万未満| C[課長承認]\nB -->|10万以上| D[部長承認]\nB -->|100万以上| E[役員承認]\nC -->|承認| F[完了]\nD -->|承認| F\nE -->|承認| F\nF -->|再申請| A",
  "groups": "flowchart TD\nsubgraph g1[コアサービス]\nO[注文] -.->|在庫引当| I[在庫]\nend\nsubgraph g2[データ層]\nD1[注文DB]\nD2[在庫DB]\nend\nG[Gateway] --> O\nG --> I\nO -->|SQL| D1\nI -->|SQL| D2",
  "shrunk chain, TB": chain("TD"),
  "shrunk chain, LR": chain("LR"),
  "class": "classDiagram\nAnimal <|-- Dog : 継承\nAnimal *-- Leg : 構成\nDog --> Food : eats",
  "ER": "erDiagram\nCUSTOMER ||--o{ ORDER : places\nORDER ||--|{ LINE_ITEM : contains\nCUSTOMER }|..|{ ADDRESS : uses",
};

type Drawn = { runs: TextRun[]; box: Box; opts: TextOpts };
type Pt = { x: number; y: number };

function record(s: DiagramSpec, region?: Box): { texts: Drawn[]; lines: [Pt, Pt][] } {
  const texts: Drawn[] = [];
  const lines: [Pt, Pt][] = [];
  const t: DrawTarget = {
    background() {}, shape() {}, wedge() {}, beginGroup() {}, endGroup() {},
    line(a, b) { lines.push([a, b]); },
    text(runs, box, opts) { texts.push({ runs, box, opts }); },
  };
  paintDiagram(t, s, { omitTitle: true, region });
  return { texts, lines };
}

const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** Any of 200 points along the line strictly inside the box. */
const passes = ([p, q]: [Pt, Pt], b: Box): boolean =>
  Array.from({ length: 201 }, (_, i) => ({ x: p.x + ((q.x - p.x) * i) / 200, y: p.y + ((q.y - p.y) * i) / 200 }))
    .some((c) => c.x > b.x + 1e-6 && c.x < b.x + b.w - 1e-6 && c.y > b.y + 1e-6 && c.y < b.y + b.h - 1e-6);

const isEdgeLabel = (d: Drawn): boolean => d.opts.tight === true;

describe("#875 edge labels are readable", () => {
  for (const [name, src] of Object.entries(FIGURES)) {
    for (const region of [undefined, { x: 7, y: 1.6, w: 5.6, h: 4.8 }]) {
      it(`${name} (${region ? "beside text" : "full slide"}): fit their box and keep clear of everything`, () => {
        const s = spec(src);
        const { texts, lines } = record(s, region);
        const labels = texts.filter(isEdgeLabel);
        expect(labels.map((l) => l.runs.map((r) => r.text).join("")).sort().map((x) => x.replace(/\s/g, "")))
          .toEqual(s.edges.flatMap((e) => (e.label ? [e.label.replace(/\s/g, "")] : [])).sort());
        // A group's box holds its nodes, so a label inside a group is in the right place; only nodes must stay clear.
        const boxes = diagramNodeBoxes(s, { omitTitle: true, region }) ?? new Map<string, Box>();
        const nodes = [...boxes].filter(([id]) => s.nodes.some((n) => n.id === id)).map(([, b]) => b);
        for (const [i, l] of labels.entries()) {
          for (const r of l.runs) expect(estTextWidth(r.text, r.fontSize) / 72).toBeLessThanOrEqual(l.box.w);
          expect((l.runs.length * l.runs[0].fontSize * 1.2) / 72).toBeLessThanOrEqual(l.box.h + 1e-9);
          for (const n of nodes) expect(overlap(l.box, n)).toBeLessThan(1e-6);
          for (const [j, o] of labels.entries()) if (j !== i) expect(overlap(l.box, o.box)).toBeLessThan(1e-6);
          expect(lines.filter((ln) => passes(ln, l.box))).toEqual([]);
        }
      });
    }
  }

  it("keeps clear of the header of a lane and of the gap between two lanes", () => {
    const base = mermaidToDiagramSpec("flowchart LR\nA[受付] -->|依頼| B[実装]")!;
    const lanes = (["l1", "l2"] as const).map((id) => ({ id, label: id, style: { header_fill: "#1E2761", header_font_color: "#FFFFFF", border: "#CBD5E1", border_width: 1 } }));
    for (const direction of ["LR", "TB"] as const) {
      const s: DiagramSpec = { ...base, direction, lanes, nodes: base.nodes.map((n, i) => ({ ...n, lane: lanes[i].id })) };
      const bands: Box[] = [];
      const labels: Box[] = [];
      paintDiagram({
        background() {}, line() {}, wedge() {}, beginGroup() {}, endGroup() {},
        shape(_k, box, o) { if (/^#?(F8FAFC|EFF3F8)$/.test(o.fill ?? "")) bands.push(box); },
        text(_r, box, o) { if (o.tight) labels.push(box); },
      }, s, { omitTitle: true });
      expect(bands).toHaveLength(2);
      expect(labels).toHaveLength(1);
      expect(bands.filter((b) => Math.abs(overlap(labels[0], b) - labels[0].w * labels[0].h) < 1e-6)).toHaveLength(1);
    }
  });

  it("sits right of a vertical line and above a horizontal one when nothing is in the way", () => {
    const free = { nodes: [], marks: [], frames: [], lines: [] };
    const [v] = placeEdgeLabels([{ text: "HTTPS", points: [{ x: 5, y: 1 }, { x: 5, y: 3 }], fontSize: 9 }], free);
    expect(v.box.x).toBeGreaterThan(5);
    expect(v.box.y + v.box.h / 2).toBeCloseTo(2, 6);
    const [h] = placeEdgeLabels([{ text: "HTTPS", points: [{ x: 1, y: 3 }, { x: 5, y: 3 }], fontSize: 9 }], free);
    expect(h.box.y + h.box.h).toBeLessThan(3);
    expect(h.box.x + h.box.w / 2).toBeCloseTo(3, 6);
  });

  it("never cuts an English word when it breaks a long label", () => {
    const text = "authentication required before synchronization";
    const [p] = placeEdgeLabels([{ text, points: [{ x: 1, y: 3 }, { x: 5, y: 3 }], fontSize: 9 }], { nodes: [], marks: [], frames: [], lines: [] });
    expect(p.lines.length).toBeGreaterThan(1);
    expect(p.lines.join(" ")).toBe(text);
  });
});

/** Every text box of the slide: its paragraphs, alignment and wrap mode. */
async function pptxTexts(s: DiagramSpec): Promise<{ xml: string; boxes: { lines: string[]; algn: (string | undefined)[]; wrap?: string }[] }> {
  const zip = await JSZip.loadAsync(await renderToBuffer(s));
  const xml = await zip.file("ppt/slides/slide1.xml")!.async("string");
  const boxes = [...xml.matchAll(/<p:txBody>([\s\S]*?)<\/p:txBody>/g)].map(([, body]) => {
    const paras = [...body.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)].map((m) => m[1]);
    return {
      lines: paras.map((p) => [...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join("")),
      algn: paras.map((p) => /<a:pPr[^>]*\balgn="(\w+)"/.exec(p)?.[1]),
      wrap: /<a:bodyPr[^>]*\bwrap="(\w+)"/.exec(body)?.[1],
    };
  }).filter((b) => b.lines.join("") !== "");
  return { xml, boxes };
}

const svgTexts = (s: DiagramSpec): { lines: string[]; anchor: string }[] =>
  [...renderDiagramToSvg(s, {}).matchAll(/<text text-anchor="(\w+)">([\s\S]*?)<\/text>/g)]
    .map(([, anchor, body]) => ({ anchor, lines: [...body.matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map((m) => m[1]) }));

const ANCHOR: Record<string, string> = { l: "start", ctr: "middle", r: "end" };

describe("#931 preview and PPTX agree on every text", () => {
  const withMembers = "classDiagram\nclass Order {\n+int no\n+date orderedAt\n+total()\n+cancel()\n}\nOrder --> Item : 含む";
  for (const [name, src] of Object.entries({ ...FIGURES, "class members": withMembers })) {
    it(`${name}: same alignment, same lines`, async () => {
      const s = { ...spec(src), title: "図の題" };
      const { xml, boxes } = await pptxTexts(s);
      expect(boxes.map((b) => ({ anchor: ANCHOR[b.algn[0] ?? ""], lines: b.lines }))).toEqual(svgTexts(s));
      // a:pPr is only valid first in its paragraph
      expect(xml).not.toMatch(/<\/a:r><a:pPr/);
    });
  }

  it("a group's name is left-aligned and an edge label centred, unwrapped, in both", async () => {
    const { boxes } = await pptxTexts(spec(FIGURES.groups));
    expect(boxes.find((b) => b.lines[0] === "コアサービス")?.algn).toEqual(["l"]);
    const label = boxes.find((b) => b.lines[0] === "在庫引当");
    expect(label?.algn).toEqual(["ctr"]);
    expect(label?.wrap).toBe("none");
  });
});
