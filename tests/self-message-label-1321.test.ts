/**
 * self-message-label-1321.test.ts — #1321: in a sequence figure beside text, the label of a message to oneself does not
 * meet the label of the next message, and stays in the figure's place.
 */
import { describe, expect, it } from "vitest";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { computeSequenceLayout } from "../src/engine/diagram-sequence";
import { paintedExtent } from "../src/engine/figure-painted-extent";

const BOX = { x: 7, y: 1.8, w: 5.6, h: 4.6, textPt: 18 };
const figure = (...lines: string[]) => mermaidToDiagramSpec(["sequenceDiagram", "participant A as 申請者", "participant B as 購買システム", "participant C as 承認者", ...lines].join("\n"))!;
const rows = (spec: ReturnType<typeof figure>, fit?: typeof BOX & { pt?: number }) => {
  const lay = computeSequenceLayout(spec, 0.8, fit);
  return { pt: lay.pt, steps: lay.msgs.slice(1).map((m, i) => m.y - lay.msgs[i].y) };
};

describe("labels of a message to oneself (#1321)", () => {
  const spec = figure("A->>B: 備品の購入を申請", "B->>B: 予算残高を照合する", "B->>C: 承認を依頼", "C->>B: 承認の結果を返す");

  it("the label of the next message stands below it, at every text size", () => {
    for (const pt of [undefined, 9, 11, 13]) {
      const { pt: size, steps } = rows(spec, { ...BOX, pt });
      const half = (size * 1.2) / 72 / 2;
      // the one label is centred 0.15in below its line, the other 0.155in above the next line
      expect(0.15 + half).toBeLessThan(steps[1] - 0.155 - half);
    }
  });

  it("only that row grows: the others, and a next message on the other side, keep their distance", () => {
    const { steps } = rows(spec, BOX);
    expect(steps[0]).toBeCloseTo(steps[2], 9);
    expect(steps[1]).toBeGreaterThan(steps[0]);
    const back = rows(figure("A->>B: 申請", "B->>B: 予算残高を照合する", "B->>A: 結果を通知"), BOX).steps;
    expect(back[1]).toBeCloseTo(back[0], 9);
  });

  it("a full slide has the room already and keeps its rows", () => {
    for (const s of rows(spec).steps) expect(s).toBeCloseTo(0.5, 9);
  });

  it("the label beside the last participant stays in the figure's place", () => {
    const last = figure("A->>C: 申請の内容を送付", "C->>C: 申請の内容を確かめる", "C->>A: 結果を通知");
    const e = paintedExtent(last, { omitTitle: true, useHeaderBar: false, region: BOX })!;
    expect(e.maxX).toBeLessThanOrEqual(BOX.x + BOX.w + 0.01);
  });
});
