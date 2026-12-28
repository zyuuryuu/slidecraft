/** A slice gets its share written whenever the number has the width for it where it stands, near the rim for a narrow slice. */
import { describe, it, expect } from "vitest";
import { computePieLayout } from "../src/engine/diagram-pie";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { renderDiagramToSvg } from "../src/engine/svg-writer";

const pie = (values: number[]) => mermaidToDiagramSpec(`pie\n${values.map((v, i) => `  "項目${i + 1}" : ${v}`).join("\n")}`)!;
const shares = (values: number[], region?: { x: number; y: number; w: number; h: number }) =>
  [...renderDiagramToSvg(pie(values), region ? { region } : {}).matchAll(/>(\d+%)</g)].map((m) => m[1]);

describe("the share of a narrow slice", () => {
  const SMALL = { x: 7.3, y: 2.4, w: 5.1, h: 3.6 }; // the right box of the Executive template, under the pie's heading

  it("is written in a small pie too", () => {
    expect(computePieLayout(pie([32, 21, 18, 14, 9, 6]), 0.8, SMALL).r).toBeLessThan(1.1);
    expect(shares([32, 21, 18, 14, 9, 6], SMALL)).toEqual(["32%", "21%", "18%", "14%", "9%", "6%"]);
  });

  it("is left to the legend where the slice is narrower than the number", () => {
    expect(shares([60, 38, 2], SMALL)).toEqual(["60%", "38%"]);
  });
});
