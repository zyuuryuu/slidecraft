/**
 * layout-block-tint-bg.test.ts — #1177: `color-mix(in srgb, X p%, var(--bg1))`, a quiet fill on light AND dark
 * templates (a mix toward white turns into the brightest thing on a dark page). `small` stays readable.
 */
import { describe, it, expect } from "vitest";
import { parseColor } from "../src/engine/layout-block-color";
import { contrastRatio } from "../src/engine/contrast";
import { planLayoutBlock, layoutColorHex } from "../src/engine/layout-block-paint";
import { layoutBlockShapeXml } from "../src/engine/layout-block-ooxml";
import { layoutBlockPrompt } from "../src/engine/layout-block-guide";

const BOX = { x: 0.8, y: 1.8, w: 11.7, h: 4.8 };
const LIGHT = { tx1: "1E293B", bg1: "FFFFFF", accent1: "0B6DB3" };
const DARK = { tx1: "FFFFFF", bg1: "1A1A1F", accent1: "E3A63A" };
const mix = (token: string, to: string) => parseColor(`color-mix(in srgb, var(--${token}) 12%, ${to})`)!;

describe("a tint toward the page's own background", () => {
  it("is what a mix toward white is on a white page", () => {
    for (const t of ["tx1", "accent1"]) expect(layoutColorHex(mix(t, "var(--bg1)"), LIGHT)).toBe(layoutColorHex(mix(t, "white"), LIGHT));
  });
  it("stays close to a dark page, and default text reads on it", () => {
    for (const t of ["tx1", "accent1"]) {
      const hex = layoutColorHex(mix(t, "var(--bg1)"), DARK);
      expect(contrastRatio(hex, DARK.bg1)).toBeGreaterThan(1.1);
      expect(contrastRatio(hex, DARK.bg1)).toBeLessThan(2);
      expect(contrastRatio(hex, DARK.tx1)).toBeGreaterThan(7);
    }
    expect(contrastRatio(layoutColorHex(mix("tx1", "white"), DARK), DARK.bg1)).toBeGreaterThan(10); // the problem
  });
  it("is the colour a browser mixes, to within a rounding step", () => {
    const rgb = (h: string) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    const want = rgb(DARK.accent1).map((v, i) => v * 0.12 + rgb(DARK.bg1)[i] * 0.88);
    rgb(layoutColorHex(mix("accent1", "var(--bg1)"), DARK)).forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThan(6));
  });
  it("is exported as a theme colour with a brightness, as every other mix is", async () => {
    const src = `<div style="background:color-mix(in srgb, var(--tx1) 12%, var(--bg1)); padding:6px"><p>会員の確認</p></div>`;
    const { issues } = planLayoutBlock(src, BOX, { basePt: 14, themeColors: DARK });
    expect(issues).toEqual([]);
    expect(JSON.stringify(await layoutBlockShapeXml(src, BOX, { basePt: 14, themeColors: DARK }))).toMatch(/schemeClr val=\\?"tx1\\?"><a:lumMod val=\\?"12000\\?"\/><a:lumOff val=/);
  });
  it("no other pair of theme colours can be mixed", () => {
    expect(parseColor("color-mix(in srgb, var(--accent1) 50%, var(--accent2))")).toBeUndefined();
  });
  it("the guide's examples use it", () => {
    expect(layoutBlockPrompt()).toContain("color-mix(in srgb, var(--accent1) 12%, var(--bg1))");
  });
  it("the guide says that an accent's number does not mean good or bad: accent1 is red in one template and green in another", () => {
    expect(layoutBlockPrompt()).toMatch(/An accent never means good \/ bad/);
  });
});

describe("font-size: small", () => {
  const pt = (basePt: number) => { const { laid, issues } = planLayoutBlock(`<p style="font-size:small">a</p>`, BOX, { basePt }); return [laid.kids[0].pt, issues.length]; };
  it("does not go below 10pt where the body text is larger than that", () => {
    expect(pt(12)).toEqual([10, 0]);
    expect(pt(20)).toEqual([16, 0]);
  });
  it("never gets larger than a body text that is itself smaller, which is reported", () => {
    expect(pt(9)).toEqual([9, 1]);
  });
});

it("a heading and the line under it take the same colour on one filled box, whatever their size", () => {
  const colors = { tx1: "2B2724", bg1: "FFFFFF", accent1: "C4451A" }; // tx1 reads at 3.0:1, white at 4.9:1
  const { laid } = planLayoutBlock(`<div style="background:var(--accent1); padding:8px"><p><strong>広げる</strong></p><p style="font-size:small">全拠点が同じやり方</p></div>`, BOX, { basePt: 18, themeColors: colors });
  const texts = (l: typeof laid): (typeof laid)[] => (l.lines?.length ? [l] : l.kids.flatMap(texts));
  expect(texts(laid).map((t) => t.color && layoutColorHex(t.color, colors))).toEqual(["FFFFFF", "FFFFFF"]);
});
