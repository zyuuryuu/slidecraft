/**
 * figure-branches-268.test.ts — what the sample decks showed in PowerPoint and in the second look at the flow figures:
 *  - the lines from one box to the boxes under it leave at one place, also when there are only two;
 *  - 「はい」/「いいえ」 stand beside their own branch, never beside the stem the branches share, and alike at every
 *    decision of a figure;
 *  - a note in a box stands below the name, at 12pt or more; a number stays above it, larger;
 *  - the names of nested frames have one size, 12pt where the figure is as wide as the slide.
 */
import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { loadDiagramYaml } from "../src/engine/diagram-yaml";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { DiagramSpecSchema, type DiagramSpec } from "../src/engine/schema";
import { diagramNodeBoxes, paintDiagram, type Box, type DrawTarget, type FigureBox, type TextOpts, type TextRun } from "../src/engine/diagram-painter";
import { arrangedIn } from "../src/engine/figure-draw-region";
import { ownRuns } from "../src/engine/edge-label-fans";
import { breakLabel } from "../src/engine/figure-label-break";
import { renderToBuffer } from "../src/engine/pptx-writer";

type Pt = { x: number; y: number };
type Text = { runs: TextRun[]; box: Box; opts: TextOpts };

function draw(spec: DiagramSpec, region: FigureBox): { texts: Text[]; lines: [Pt, Pt][]; boxes: Map<string, Box> } {
  const texts: Text[] = [];
  const lines: [Pt, Pt][] = [];
  const t: DrawTarget = {
    background() {}, shape() {}, wedge() {}, beginGroup() {}, endGroup() {},
    line(a, b) { lines.push([a, b]); },
    text(runs, box, opts) { texts.push({ runs, box, opts }); },
  };
  paintDiagram(t, spec, { omitTitle: true, region });
  return { texts, lines, boxes: diagramNodeBoxes(spec, { omitTitle: true, region })! };
}
const yaml = (src: string): DiagramSpec => DiagramSpecSchema.parse(loadDiagramYaml(src));
const mermaid = (src: string): DiagramSpec => mermaidToDiagramSpec(src)!;
const said = (texts: Text[], s: string): Text[] => texts.filter((t) => t.runs.map((r) => r.text).join("") === s);
const mid = (b: Box): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

const WIDE = { x: 0.8, y: 1.6, w: 11.7, h: 4.9 };
const HALF = { x: 7, y: 1.6, w: 5.6, h: 4.8 };

describe("lines from one box to several", () => {
  const org = (type: string, direction = "TB"): string => `type: ${type}
direction: ${direction}
nodes: [{id: a, label: 推進責任者}, {id: b, label: 業務改善}, {id: c, label: 情報}, {id: d, label: 経理}, {id: e, label: 営業担当}, {id: f, label: 製造担当}]
edges: [{from: a, to: b}, {from: a, to: c}, {from: a, to: d}, {from: b, to: e}, {from: b, to: f}]`;

  for (const type of ["orgchart", "flowchart"]) {
    it(`${type}: two lines leave the middle of the box together`, () => {
      const { lines, boxes } = draw(yaml(org(type)), WIDE);
      const b = boxes.get("b")!;
      const starts = lines.flat().filter((p) => Math.abs(p.y - (b.y + b.h)) < 0.01);
      expect(starts.length).toBeGreaterThan(0);
      for (const p of starts) expect(p.x).toBeCloseTo(mid(b).x, 3);
    });
  }

  it("lines with a place chosen by hand keep it", () => {
    const { lines, boxes } = draw(yaml(org("flowchart").replace("{from: b, to: f}", "{from: b, to: f, style: {srcPort: 0.4}}")), WIDE);
    const b = boxes.get("b")!;
    const xs = new Set(lines.flat().filter((p) => Math.abs(p.y - (b.y + b.h)) < 0.01).map((p) => p.x.toFixed(2)));
    expect(xs.size).toBe(2);
  });
});

describe("the labels of branches", () => {
  const TWO = "A{14日以内か} -->|はい| B{未使用か}\nA -->|いいえ| C[断る]\nB -->|はい| D[返金する]\nB -->|いいえ| E[交換する]";
  const ONE = "S[申請] --> A{金額は10万円以上か}\nA -->|はい| C[部長の承認]\nA -->|いいえ| D[課長の承認]\nC --> E[経理]\nD --> E";

  for (const [name, region] of [["full slide", WIDE], ["beside text", HALF]] as const) {
    for (const dir of ["TD", "LR"]) {
      it(`${dir}, ${name}: each stands nearer to its own box than to the other`, () => {
        const { texts, boxes } = draw(mermaid(`flowchart ${dir}\n${ONE}`), region);
        const at = (id: string): Pt => mid(boxes.get(id)!);
        const across = (p: Pt): number => (dir === "TD" ? p.x : p.y);
        const middle = across(at("A"));
        for (const [label, id] of [["はい", "C"], ["いいえ", "D"]]) {
          const [t] = said(texts, label);
          const [from, to] = dir === "TD" ? [t.box.x, t.box.x + t.box.w] : [t.box.y, t.box.y + t.box.h];
          // wholly on its branch's side of the common stem
          if (across(at(id)) < middle) expect(to).toBeLessThanOrEqual(middle + 1e-6);
          else expect(from).toBeGreaterThanOrEqual(middle - 1e-6);
        }
      });
    }

    it(`${name}: both decisions of a figure place them alike`, () => {
      const { texts, boxes } = draw(mermaid(`flowchart TD\n${TWO}`), region);
      const offsets = [["はい", ["B", "D"]], ["いいえ", ["C", "E"]]].flatMap(([label, ids]) =>
        said(texts, label as string).sort((a, b) => a.box.y - b.box.y).map((t, i) => {
          const target = boxes.get((ids as string[])[i])!;
          return { x: t.box.x - mid(target).x, y: target.y - mid(t.box).y };
        }));
      expect(offsets).toHaveLength(4);
      for (const o of offsets) {
        expect(o.x).toBeCloseTo(offsets[0].x, 1);
        expect(o.y).toBeCloseTo(offsets[0].y, 1);
      }
    });
  }

  it("the own part of a line leaves out what another line runs on", () => {
    const p = (x: number, y: number): Pt => ({ x, y });
    const left = [p(2, 0), p(2, 1), p(0, 1), p(0, 2)];
    const right = [p(2, 0), p(2, 1), p(4, 1), p(4, 2)];
    const segs = [left, right].flatMap((l) => l.slice(1).map((q, i) => [l[i], q] as const));
    expect(ownRuns(left, segs).map(({ p: a, q }) => [a, q])).toEqual([[p(2, 1), p(0, 1)], [p(0, 1), p(0, 2)]]);
    // a straight line under the stem keeps its lower half
    const down = [p(2, 0), p(2, 2)];
    expect(ownRuns(down, [...segs, [down[0], down[1]]]).map(({ p: a, q }) => [a, q])).toEqual([[p(2, 1), p(2, 2)]]);
    // two lines on top of each other: nothing is its own, so the whole line counts
    expect(ownRuns(down, [[down[0], down[1]], [down[0], down[1]]])).toHaveLength(1);
  });
});

describe("room for the labels beside text", () => {
  const FLOW = "flowchart TD\nA[申請] --> B{金額は10万円以上か}\nB -->|はい| C[部長の承認]\nB -->|いいえ| D[課長の承認]\nC --> E[経理]\nD --> E";
  for (const column of [HALF, { x: 7.6, y: 1.25, w: 5.1, h: 5.1 }, { x: 6.9, y: 1.8, w: 5.3, h: 4.7 }]) {
    it(`each stands below the branching line, right beside its arrow (${column.w}in wide)`, () => {
      const s = mermaid(FLOW);
      const region = arrangedIn(s, column);
      const { texts, lines, boxes } = draw(s, region);
      for (const [label, id] of [["はい", "C"], ["いいえ", "D"]]) {
        const [t] = said(texts, label);
        const target = boxes.get(id)!;
        const arrow = lines.find(([p, q]) => Math.abs(p.x - q.x) < 1e-6 && Math.abs(q.y - target.y) < 0.01 && Math.abs(q.x - mid(target).x) < 0.01)!;
        expect(t.box.y).toBeGreaterThanOrEqual(arrow[0].y - 1e-6);
        expect(t.box.x - arrow[0].x).toBeGreaterThan(0);
        expect(t.box.x - arrow[0].x).toBeLessThan(0.15);
        expect(arrow[1].y - arrow[0].y).toBeGreaterThan(0.2);
        expect(t.box.x + t.box.w).toBeLessThanOrEqual(column.x + column.w + 0.1);
      }
    });
  }
});

describe("text in boxes and frames", () => {
  it("a note stands below the name at 12pt or more, a number above it and larger", () => {
    const { texts } = draw(yaml(`type: flowchart
direction: LR
nodes: [{id: a, label: 本部, sublabel: 価格と仕入れを決める}, {id: b, label: 店, sublabel: "−12%"}]
edges: [{from: a, to: b}]`), WIDE);
    const [note] = said(texts, "本部価格と仕入れを決める");
    expect(note.runs[1].fontSize).toBeLessThan(note.runs[0].fontSize);
    const [number] = said(texts, "−12%店");
    expect(number.runs[0].fontSize).toBeGreaterThan(number.runs[1].fontSize);
    expect(note.runs[1].fontSize).toBeGreaterThanOrEqual(12);
  });

  it("the names of frames inside a frame are as large as the outer one's", () => {
    const { texts } = draw(mermaid("flowchart LR\nS[店舗] --> A\nsubgraph net[本社のネットワーク]\nsubgraph w[業務の区画]\nA[受付] --> B[在庫]\nend\nsubgraph r[記録の区画]\nC[台帳] --> D[控え]\nend\nend\nB --> C"), WIDE);
    const sizes = ["本社のネットワーク", "業務の区画", "記録の区画"].map((s) => said(texts, s)[0].runs[0].fontSize);
    for (const pt of sizes) expect(pt).toBeCloseTo(12, 1);
  });
});

describe("the name of a line back, and where names break", () => {
  const BACK = "flowchart TD\nsubgraph w[受付の窓口]\nA[受付] --> B[審査]\nend\nsubgraph d[データ]\nD[(台帳)]\nend\nB --> C{承認?}\nC -->|はい| E[完了]\nC -->|いいえ| A\nB -->|登録| D";
  it("stands on the outer side of its line, away from the lines between other boxes", () => {
    const { texts, lines, boxes } = draw(mermaid(BACK), HALF);
    const [no] = said(texts, "いいえ");
    const review = boxes.get("B")!;
    const others = lines.filter(([p]) => Math.abs(p.y - (review.y + review.h)) < 0.01); // from 審査 down
    expect(others.length).toBeGreaterThan(0);
    const outermost = Math.max(...lines.flat().map((p) => p.x));
    expect(no.box.x).toBeGreaterThanOrEqual(outermost);
  });

  it("a name breaks where a reader pauses, in one paragraph", async () => {
    expect(breakLabel("請求書を受け取る", 2, (l) => l.length <= 7)).toEqual(["請求書を", "受け取る"]);
    expect(breakLabel("内容を照合する", 2, (l) => l.length <= 5)).toEqual(["内容を", "照合する"]);
    expect(breakLabel("届いてから14日以内か", 2, (l) => l.length <= 7)).toEqual(["届いてから", "14日以内か"]);
    expect(breakLabel("ロードバランサ", 2, () => true)).toBeUndefined();
    // a number, its 万 / 億 and its unit are one word
    expect(breakLabel("金額は10万円以上か", 2, (l) => l.length <= 7)).toEqual(["金額は", "10万円以上か"]);
    expect(breakLabel("商店街の1店から", 2, (l) => l.length <= 6)).toEqual(["商店街の", "1店から"]);
    expect(breakLabel("3時間以内に2か月分を送る", 2, (l) => l.length <= 8)).toEqual(["3時間以内に", "2か月分を送る"]);
    expect(breakLabel("申請書類の確認と記録と保管", 3, (l) => l.length <= 6)).toEqual(["申請書類の", "確認と", "記録と保管"]);
    const s = yaml("type: flowchart\nnodes: [{id: a, label: 請求書を受け取って内容を照合する}, {id: b, label: 次}]\nedges: [{from: a, to: b}]\nlayout: {node_width: 1.6}");
    const xml = await (await JSZip.loadAsync(await renderToBuffer(s))).file("ppt/slides/slide1.xml")!.async("string");
    const paragraph = [...xml.matchAll(/<a:p>.*?<\/a:p>/g)].map((m) => m[0]).find((p) => p.includes("請求書を"))!;
    expect([...paragraph.matchAll(/<a:t>([^<]*)/g)].map((m) => m[1]).join("")).toBe("請求書を受け取って内容を照合する");
    expect(paragraph).toContain("<a:br");
  });
});

describe("a decision in a column beside text", () => {
  const spec = mermaid("flowchart TD\nS[申請] --> A{金額は10万円以上か}\nA -->|はい| C[部長の承認]\nA -->|いいえ| D[課長の承認]\nC --> E[経理]\nD --> E");
  it.each([{ x: 6.9, y: 1.8, w: 5.3, h: 4.7 }, { x: 7.6, y: 1.2, w: 5.2, h: 5.4 }])("breaks the question into two lines and keeps arrows that are seen as such (%o)", (column) => {
    const { texts, boxes } = draw(spec, arrangedIn(spec, { ...column, textPt: 18 }));
    const question = said(texts, "金額は10万円以上か")[0];
    expect(question.runs.map((r) => r.text)).toEqual(["金額は", "10万円以上か"]);
    expect(question.runs[0].fontSize).toBeGreaterThanOrEqual(14);
    const below = (a: string, b: string) => boxes.get(b)!.y - boxes.get(a)!.y - boxes.get(a)!.h;
    for (const [a, b] of [["S", "A"], ["A", "C"], ["C", "E"]]) expect(below(a, b)).toBeGreaterThanOrEqual(0.36);
  });
});
