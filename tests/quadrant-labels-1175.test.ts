/** #1175: 4 象限の点の名前が、中央の線・象限の名前・ほかの点・ほかの名前に重ならない。 */
import { describe, it, expect } from "vitest";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { computeQuadrantLayout } from "../src/engine/diagram-quadrant";
import { areaAt } from "../src/engine/quadrant-data";
import { overlapArea } from "../src/engine/point-labels";

const POINTS: [string, number, number][] = [
  ["転記の自動化", 0.3, 0.8], ["帳票の統一", 0.78, 0.7], ["承認の代理", 0.42, 0.6], ["色の変更", 0.35, 0.2], ["中央の案", 0.52, 0.47], ["端の案", 0.98, 0.1],
];
const spec = mermaidToDiagramSpec(`quadrantChart\n  x-axis 手間が小さい --> 手間が大きい\n  y-axis 効果が小さい --> 効果が大きい\n  quadrant-1 計画して進める\n  quadrant-2 すぐに着手\n  quadrant-3 見送る\n  quadrant-4 後で考える\n${POINTS.map(([n, x, y]) => `  ${n}: [${x}, ${y}]`).join("\n")}`)!;

describe.each([["全面", undefined], ["文の横", { w: 6.5, h: 5 }], ["せまい列", { w: 5, h: 4.5 }]] as const)("%s", (_n, region) => {
  const lay = computeQuadrantLayout(spec, 1, region);
  const mid = lay.size / 2;
  it("中央の線をまたがず、枠の中に収まる", () => {
    for (const p of lay.points) {
      const b = p.at.box;
      expect(overlapArea(b, { x: lay.x0 + mid - 0.01, y: lay.y0, w: 0.02, h: lay.size }), p.label).toBeCloseTo(0, 6);
      expect(overlapArea(b, { x: lay.x0, y: lay.y0 + mid - 0.01, w: lay.size, h: 0.02 }), p.label).toBeCloseTo(0, 6);
      expect(b.x, p.label).toBeGreaterThanOrEqual(lay.x0 - 1e-6);
      expect(b.x + b.w, p.label).toBeLessThanOrEqual(lay.x0 + lay.size + 1e-6);
    }
  });
  it("象限の名前は 1 行で書かれ、点とその名前に重ならない", () => {
    expect(lay.names.map((n) => n.lines)).toEqual([["すぐに着手"], ["計画して進める"], ["見送る"], ["後で考える"]]);
    for (const n of lay.names) for (const p of lay.points) {
      expect(overlapArea(n.box, p.at.box), `${n.lines[0]} / ${p.label}`).toBeCloseTo(0, 6);
    }
  });
  it("名前どうし・ほかの点と重ならない", () => {
    lay.points.forEach((p, i) => lay.points.forEach((o, j) => {
      if (i === j) return;
      expect(overlapArea(p.at.box, o.at.box), `${p.label} / ${o.label}`).toBeCloseTo(0, 6);
      expect(overlapArea(p.at.box, { x: o.px - 0.07, y: o.py - 0.07, w: 0.14, h: 0.14 }), `${p.label} / ${o.label}`).toBeCloseTo(0, 6);
    }));
  });
});

it("いちばん小さい枠では、象限の名前を語の切れ目で 2 行にし、点の名前はその下を避ける", () => {
  const long = { ...spec, quadrant: { ...spec.quadrant!, q1: "来年度に計画して進める" } };
  const lay = computeQuadrantLayout(long, 1, { w: 3.4, h: 3.4 });
  const wrapped = lay.names.find((n) => n.lines.length > 1)!;
  expect(wrapped.lines).toEqual(["来年度に", "計画して進める"]);
  expect(wrapped.box.h).toBeGreaterThanOrEqual((2 * lay.namePt * 1.2) / 72);
  for (const p of lay.points) expect(overlapArea(wrapped.box, p.at.box), p.label).toBeCloseTo(0, 2);
});

it("小さい枠でも、余白を少し詰めれば入る名前は 1 行のまま", () => {
  const lay = computeQuadrantLayout(spec, 1, { w: 3.6, h: 2.9 });
  expect(lay.names.every((n) => n.lines.length === 1)).toBe(true);
  for (const n of lay.names) expect(n.box.w).toBeLessThan(lay.size / 2);
});

const SAMPLE_X = [0.25, 0.75, 0.35, 0.3]; // 内蔵テンプレートの見本。「承認の代理」が隣の領域に入っていた
const FOUR = spec.quadrant!.points.slice(0, 4);
const FOURS = { "上の点": FOUR, "見本の点": FOUR.map((p, i) => ({ ...p, x: SAMPLE_X[i] })) };
const FRAMES = [[6.5, 5], [5, 4.5], [4.2, 4], [3.8, 3.6], [3.4, 3.4], [3.6, 2.9]];
describe.each(Object.entries(FOURS).flatMap(([name, points]) => FRAMES.map(([w, h]) => ({ name, w, h, points }))))("$name、枠 $w x $h", ({ w, h, points }) => {
  const four = { ...spec, quadrant: { ...spec.quadrant!, points } };
  const lay = computeQuadrantLayout(four, 1, { w, h });
  const half = lay.size / 2;
  it("点の名前は、点と同じ領域の中に書かれる（隣の領域に入ると、別の意味になる）", () => {
    four.quadrant.points.forEach((p, i) => {
      const area = areaAt(p.x, p.y);
      const cell = { x: lay.x0 + (area === "q1" || area === "q4" ? half : 0), y: lay.y0 + (area === "q3" || area === "q4" ? half : 0), w: half, h: half };
      const b = lay.points[i].at.box;
      expect(overlapArea(b, cell), p.label).toBeCloseTo(b.w * b.h, 6);
    });
  });
  it("領域の名前は語の途中で折れず、点とその名前に重ならない", () => {
    for (const n of lay.names) {
      expect(n.lines).toHaveLength(1);
      for (const p of lay.points) expect(overlapArea(n.box, p.at.box), `${n.lines[0]} / ${p.label}`).toBeCloseTo(0, 6);
    }
  });
});
