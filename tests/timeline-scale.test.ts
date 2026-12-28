/**
 * timeline-scale.test.ts — a timeline whose names begin with dates keeps the distances between the dates; one without
 * dates, or with too little room for a true scale, keeps equal distances.
 */
import { describe, it, expect } from "vitest";
import { DiagramSpecSchema, type DiagramSpec } from "../src/engine/schema";
import { computeTimelineLayout } from "../src/engine/diagram-timeline";
import { datedNames, timeScale } from "../src/engine/timeline-dates";
import { estTextWidth } from "../src/engine/draw-target";

const timeline = (labels: string[], more: (i: number) => object = () => ({})): DiagramSpec =>
  DiagramSpecSchema.parse({ type: "timeline", nodes: labels.map((label, i) => ({ id: `n${i}`, label, attributes: ["出来事"], ...more(i) })) });
const steps = (s: DiagramSpec, region?: { w: number; h: number }): number[] => {
  const { periods } = computeTimelineLayout(s, 0.8, region);
  return periods.slice(1).map((p, i) => p.cx - periods[i].cx);
};
const COMPANY = ["2012年 創業", "2015年 宅配を開始", "2023年 2つ目の工場", "2026年 会員6万人"];

describe("distances follow the dates in the names", () => {
  it.each([undefined, { w: 11, h: 4 }, { w: 8.5, h: 4 }])("3, 8 and 3 years (region %o)", (region) => {
    const [a, b, c] = steps(timeline(COMPANY), region);
    expect(b / a).toBeCloseTo(8 / 3, 5);
    expect(c).toBeCloseTo(a, 5);
  });

  it("months count too", () => {
    const [a, b] = steps(timeline(["2020年4月 開始", "2020年10月 試行", "2022年4月 展開"]));
    expect(b / a).toBeCloseTo(3, 5);
    expect(timeScale(["4月1日", "4月16日", "6月1日"])?.at[1]).toBeCloseTo(0.25, 1);
    expect(timeScale(["2020/04", "2020-10", "2022.4 展開"])?.at).toEqual([0, 0.25, 1]);
  });

  it("texts stay beside each other, and the band of a section starts at its first period", () => {
    const s = timeline(COMPANY, (i) => ({ group: i < 2 ? "前期" : "後期" }));
    for (const region of [undefined, { w: 11, h: 4 }, { w: 8.5, h: 4 }]) {
      const lay = computeTimelineLayout(s, 0.8, region);
      lay.periods.forEach((p, i) => {
        for (const l of p.lines) expect(estTextWidth(l, 12) / 72).toBeLessThanOrEqual(p.labelBox.w);
        if (i) expect(p.labelBox.x).toBeGreaterThanOrEqual(lay.periods[i - 1].labelBox.x + lay.periods[i - 1].labelBox.w);
        if (i) expect(p.events[0].box.x).toBeGreaterThan(lay.periods[i - 1].events[0].box.x + lay.periods[i - 1].events[0].box.w);
      });
      const [a, b] = lay.sections;
      expect(b.x).toBeGreaterThan(a.x + a.w);
      expect(a.x + a.w).toBeGreaterThan(lay.periods[1].cx);
      // not earlier: the band stands over the same scale as the dots
      expect(a.x).toBeCloseTo(lay.periods[0].cx - 0.1, 6);
      expect(b.x).toBeCloseTo(lay.periods[2].cx - 0.1, 6);
      expect(b.x + b.w).toBeLessThanOrEqual(lay.bbox.maxX);
    }
  });
});

it("a section that is only the last period has room for its name", () => {
  for (const region of [undefined, { w: 11, h: 4 }]) {
    const last = "全社へ展開";
    const s = timeline(COMPANY, (i) => ({ group: i < 3 ? "前期" : last }));
    const lay = computeTimelineLayout(s, 0.8, region);
    expect(estTextWidth(last, 11) / 72).toBeLessThanOrEqual(lay.sections[1].w - 0.2 + 1e-9);
    expect(lay.sections[1].x).toBeCloseTo(lay.periods[3].cx - 0.1, 6);
    expect(lay.sections[1].x + lay.sections[1].w).toBeLessThanOrEqual(lay.bbox.maxX);
  }
});

it("without a scale the bands still meet between two periods", () => {
  const lay = computeTimelineLayout(timeline(["企画", "開発", "公開", "運用"], (i) => ({ group: i < 2 ? "前半" : "後半" })), 0.8, { w: 11, h: 4 });
  const middle = (lay.periods[1].cx + lay.periods[2].cx) / 2;
  expect(lay.sections[0].x + lay.sections[0].w).toBeLessThan(middle);
  expect(lay.sections[1].x).toBeCloseTo(middle + 0.05, 6);
});

describe("equal distances stay", () => {
  it.each([
    ["no dates", ["企画", "開発", "公開"]],
    ["one name without a date", ["2012年 創業", "拡大", "2026年 上場"]],
    ["dates out of order", ["2015年", "2012年", "2020年"]],
    ["parts of a year", ["2023年上期", "2024年下期", "2025年上期"]],
    ["quarters", ["2023 Q1", "2024 Q3", "2025 Q1"]],
    ["ranges", ["2012〜2015年", "2016〜2020年", "2021年〜"]],
    ["amounts", ["1000人", "1500人", "2900人"]],
    ["evenly spaced years", ["2023 企画", "2024 開発", "2025 公開"]],
  ])("%s", (_n, labels) => {
    expect(timeScale(labels)).toBeUndefined();
    const [a, b] = steps(timeline(labels));
    expect(b).toBeCloseTo(a, 6);
  });

  it("two dates too close together for their texts", () => {
    const labels = ["1950年 創業", "2015年 宅配を開始", "2016年 2つ目の工場"];
    expect(timeScale(labels)).toBeDefined();
    const [a, b] = steps(timeline(labels));
    expect(b).toBeCloseTo(a, 6);
  });
});

it("a name that is too long for one line breaks after its date", () => {
  expect(datedNames(["2012年 創業", "2015年4月：宅配"])).toEqual([["2012年", "創業"], ["2015年4月", "宅配"]]);
  const lay = computeTimelineLayout(timeline(COMPANY), 0.8, { w: 5.5, h: 3 });
  expect(lay.periods[1].lines).toEqual(["2015年", "宅配を開始"]);
  expect(computeTimelineLayout(timeline(["2023 企画", "2024 開発"]), 0.8).periods[0].lines).toEqual(["2023 企画"]);
});

it("a short text on a card breaks where a reader pauses, at 12pt or more on the slide", () => {
  const s = timeline(COMPANY, (i) => (i ? {} : { attributes: ["商店街の1店から"] }));
  for (const w of [9, 11]) {
    const region = { w, h: 4 };
    const lay = computeTimelineLayout(s, 0.8, region);
    expect(lay.periods[0].events[0].lines ?? ["商店街の", "1店から"]).toEqual(["商店街の", "1店から"]);
    const scale = Math.min((w - 0.24) / (lay.bbox.maxX - lay.bbox.minX), (4 - 0.24) / (lay.bbox.maxY - lay.bbox.minY));
    expect(11 * scale).toBeGreaterThanOrEqual(12);
  }
});

describe("a timeline with a slide of its own fills it", () => {
  const region = { w: 11.7, h: 4.8 };
  const at = (s: DiagramSpec, r = region) => {
    const lay = computeTimelineLayout(s, 0.8, r);
    const scale = Math.min((r.w - 0.24) / (lay.bbox.maxX - lay.bbox.minX), (r.h - 0.24) / (lay.bbox.maxY - lay.bbox.minY));
    return { namePt: 12 * scale, height: (lay.bbox.maxY - lay.bbox.minY) * scale };
  };
  it("with names at 18pt, and cards and distances that use the height", () => {
    const { namePt, height } = at(timeline(COMPANY));
    expect(namePt).toBeCloseTo(18, 1);
    expect(height).toBeGreaterThan(region.h * 0.45);
  });
  it("and keeps 16pt where the larger text would need more lines", () => {
    const { namePt } = at(timeline(COMPANY, () => ({ attributes: ["商店街の1店から始めて宅配も受け付けた"] })));
    expect(namePt).toBeLessThan(16.1);
  });
});
