/** #1359: a label of a message to oneself has room to spare and stands apart from the next one. #1360: lines that leave a
 *  box below it, to the left and to the right, do not cross. */
import { describe, expect, it } from "vitest";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { computeSequenceLayout } from "../src/engine/diagram-sequence";
import { paintDiagram } from "../src/engine/diagram-painter";
import { estTextWidth, type Box, type DrawTarget, type TextOpts, type TextRun } from "../src/engine/draw-target";
import { computeLayout } from "../src/engine/layout-engine";
import { nestedRoutes } from "../src/engine/nested-layout";
import type { DiagramSpec } from "../src/engine/schema";

const BESIDE = { x: 7, y: 1.8, w: 5.6, h: 4.6, textPt: 18 };
const ALONE = { x: 0.7, y: 1.6, w: 11.9, h: 5, textPt: 18 };
const figure = (...lines: string[]) => mermaidToDiagramSpec(["sequenceDiagram", "participant A as 利用者", "participant B as 窓口の端末", "participant C as 目録", ...lines].join("\n"))!;

/** The texts a figure draws, in the painter's coordinates. */
function texts(spec: DiagramSpec, region: typeof BESIDE) {
  const out: { run: TextRun; box: Box; opts: TextOpts }[] = [];
  const target = new Proxy({}, { get: (_t, name) => (name === "text" ? (runs: TextRun[], box: Box, opts: TextOpts) => out.push({ run: runs[0], box, opts }) : () => undefined) }) as DrawTarget;
  paintDiagram(target, spec, { omitTitle: true, useHeaderBar: false, region });
  return out;
}

describe("#1359 the label of a message to oneself", () => {
  const CHECK = "利用者カードの期限を確かめる";
  const spec = figure("A->>B: 本を予約する", `B->>B: ${CHECK}`, "B->>C: 在庫を問い合わせる");
  it.each([["alone", ALONE], ["beside text", BESIDE]])("%s: its box is over 5% wider than the text, and it is one line", (_n, region) => {
    const { run, box, opts } = texts(spec, region).find((t) => t.run.text === CHECK)!;
    expect(box.w * 72).toBeGreaterThan(estTextWidth(CHECK, run.fontSize) * 1.05);
    expect(opts.softLines).toBe(true);
  });
  it.each([["alone", ALONE], ["beside text", BESIDE]])("%s: a visible gap to the label of the next message", (_n, region) => {
    const { msgs, pt } = computeSequenceLayout(spec, 0.8, region);
    const half = (pt * 1.2) / 72 / 2;
    expect(msgs[2].y - 0.155 - half - (msgs[1].y + 0.15 + half)).toBeGreaterThan(0.1);
  });
  it("the place to the figure's right edge is used before the text shrinks", () => {
    const long = figure("A->>A: 予約の控えを印刷して窓口の係に渡して確かめる", "A->>C: 送る");
    const lay = computeSequenceLayout(long, 0.8, ALONE);
    expect(lay.msgs[0].labelW * 72).toBeGreaterThan(estTextWidth(long.edges[0].label!, lay.pt) * 1.05);
    expect(lay.msgs[0].fromX + lay.msgs[0].labelW).toBeLessThan(lay.bbox.maxX);
  });
});

describe("#1360 lines around a frame", () => {
  const points = (...lines: string[]) => {
    const spec = mermaidToDiagramSpec(["flowchart LR", "subgraph L[館]", "R[受付] --> S[書庫] --> W[窓口]", "end", ...lines].join("\n"))!;
    const routes = nestedRoutes(spec, computeLayout(spec));
    return (from: string, to: string) => routes.get(spec.edges.find((e) => e.from === from && e.to === to)!)!;
  };
  it("the line from the left arrives left of the one that leaves to the right", () => {
    for (const lines of [["S --- K[目録]", "O[市] -.-> S"], ["O[市] -.-> S", "S --- K[目録]"]]) {
      const at = points(...lines);
      expect(at("O", "S").at(-1)!.x).toBeLessThan(at("S", "K")[0].x);
    }
  });
  it("of two lines to the right, the one in the outer lane leaves further left", () => {
    const at = points("S --- K[目録]", "K --> M[保管]", "S -.-> M");
    const [near, far] = [at("S", "K"), at("S", "M")].sort((a, b) => a[1].y - b[1].y);
    expect(far[1].y).toBeGreaterThan(near[1].y);
    expect(far[0].x).toBeLessThan(near[0].x);
  });
});
