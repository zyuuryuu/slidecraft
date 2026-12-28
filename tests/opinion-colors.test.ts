/** The side each part of a whole is on by its name, and its colour (src/engine/opinion-colors.ts). */
import { describe, expect, it } from "vitest";
import { opinionColors, opinionOf } from "../src/engine/opinion-colors";
import { contrast } from "../src/engine/table-colors";
import { colorDistance } from "../src/engine/series-colors";

describe("opinionOf", () => {
  it("knows a name only as a whole, with or without a degree before it", () => {
    expect(["満足", "とても満足", "どちらかといえば賛成", "Strongly agree"].map(opinionOf)).toEqual([1, 1, 1, 1]);
    expect(["不満", "やや不満", "反対", "Disagree"].map(opinionOf)).toEqual([-1, -1, -1, -1]);
    expect(["どちらでもない", "無回答", "不良品の対応", "満足度", "反対側の店"].map(opinionOf)).toEqual([0, 0, 0, 0, 0]);
  });
});

describe("opinionColors", () => {
  it("needs both a good and a bad side", () => {
    expect(opinionColors(["満足", "普通"], "FFFFFF")).toBeUndefined();
    expect(opinionColors(["作業", "待ち"], "FFFFFF")).toBeUndefined();
  });
  it.each(["FFFFFF", "26262C"])("on %s the stronger the opinion the further from the page, in either order", (page) => {
    const names = ["とても満足", "やや満足", "どちらでもない", "やや不満", "とても不満"];
    const colors = opinionColors(names, page)!;
    const [a, b, middle, d, e] = colors.map((c) => contrast(c, page));
    expect([a > b, b > middle, d > middle, e > d, e / a >= 1.95]).toEqual([true, true, true, true, true]);
    expect(opinionColors([...names].reverse(), page)).toEqual([...colors].reverse());
  });
  it("on a dark page a mild opinion is as far from the strong one as from the gray between the sides", () => {
    const [strong, mild, middle] = opinionColors(["とても満足", "満足", "どちらでもない", "不満"], "26262C")!;
    expect(contrast(strong, mild)).toBeGreaterThan(1.45); // 1.38 before
    expect(colorDistance(strong, mild) / colorDistance(mild, middle)).toBeCloseTo(1, 0);
    expect(colorDistance(strong, mild)).toBeGreaterThan(20);
  });
});
