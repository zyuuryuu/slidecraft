// #1320: the text of a sequence figure is sized for its box, and a note is as wide as its text needs.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { computeSequenceLayout } from "../src/engine/diagram-sequence";
import { estTextWidth } from "../src/engine/draw-target";
import { paintedExtent } from "../src/engine/figure-painted-extent";
import { renderDiagramToSvg } from "../src/engine/svg-writer";
import SequenceDragOverlay from "../src/components/SequenceDragOverlay";
import "../src/i18n";

const NOTE = "予算超過の申請は部長の承認が必要";
const figure = (extra = "", steps = 4) => mermaidToDiagramSpec(["sequenceDiagram", "participant A as 申請者（社員）", "participant B as 購買システム", "participant C as 承認者（上長）",
  ...["A->>B: ①備品の購入申請を画面から送信", "B->>C: ②申請の内容と予算残高を確認", "C->>B: ③上長へ承認の依頼を自動で送付", "B->>A: ④承認の結果と条件を返す"].slice(0, steps), extra].filter(Boolean).join("\n"))!;
const BOX = { x: 7, y: 1.8, w: 5.6, h: 4.6, textPt: 18 };
const minPt = (spec: ReturnType<typeof figure>, region = BOX) => paintedExtent(spec, { omitTitle: true, useHeaderBar: false, region })!.minFontPt;

describe("sequence figure text (#1320)", () => {
  it("a note over one participant does not shrink the text of the figure", () => {
    const plain = minPt(figure());
    expect(plain).toBeGreaterThan(8);
    expect(minPt(figure(`Note over B: ${NOTE}`))).toBeGreaterThanOrEqual(plain * 0.99); // was about half of it
  });

  it("a note over a participant at the side stays within the figure", () => {
    for (const fit of [undefined, BOX]) for (const id of ["A", "C"]) {
      const lay = computeSequenceLayout(figure(`Note over ${id}: ${NOTE}`), 0.8, fit);
      expect(lay.notes[0].x).toBeGreaterThanOrEqual(lay.bbox.minX);
      expect(lay.notes[0].x + lay.notes[0].w).toBeLessThanOrEqual(lay.bbox.maxX);
      expect(lay.notes[0].lines).toEqual([NOTE]);
    }
  });

  it("a long note goes on in more lines that all fit, and the next row starts below it", () => {
    for (const fit of [undefined, BOX]) {
      const spec = figure(`Note right of C: ${NOTE}\nC->>A: 控えを送付`);
      const lay = computeSequenceLayout(spec, 0.8, fit);
      const [n] = lay.notes;
      expect(n.lines.length).toBeGreaterThan(1);
      expect(n.lines.join("")).toBe(NOTE);
      for (const l of n.lines) expect(estTextWidth(l, lay.pt) / 72).toBeLessThanOrEqual(n.w - 0.16);
      expect(lay.msgs[4].y).toBeGreaterThan(n.y + n.h + 0.28);
    }
  });

  it("the names grow no larger than the slide's own text, and no text gets smaller than at 9pt", () => {
    const wide = { x: 0.7, y: 3, w: 12, h: 3.6, textPt: 14 };
    const names = paintedExtent(figure(), { omitTitle: true, useHeaderBar: false, region: wide })!.maxFontPt;
    const fixed = (pt?: number) => { const l = computeSequenceLayout(figure(), 0.8, { ...wide, pt }); return l.pt * Math.min((wide.w - 0.2) / (l.bbox.maxX - l.bbox.minX), (wide.h - 0.2) / (l.bbox.maxY - l.bbox.minY)); };
    expect(names).toBeLessThanOrEqual(Math.max(14, (fixed(9) * 11) / 9) + 0.05);
    expect(fixed()).toBeGreaterThanOrEqual(fixed(9) - 1e-6);
  });

  it("the preview draws the same figure as the painter, and a drag keeps its text size", () => {
    const spec = figure(`Note over B: ${NOTE}`);
    const sizes = (svg: string) => [...svg.matchAll(/font-size="([\d.]+)px"/g)].map((m) => Number(m[1]));
    const html = renderToStaticMarkup(<SequenceDragOverlay diagramYaml={JSON.stringify(spec)} region={BOX} />);
    expect(sizes(html)).toEqual(sizes(renderDiagramToSvg(spec, { transparent: true, omitTitle: true, region: BOX })));
    const turned = { ...spec, nodes: [...spec.nodes].reverse() };
    expect(computeSequenceLayout(turned, 0.8, { ...BOX, pt: 12 }).pt).toBe(12);
  });
});
