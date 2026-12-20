/**
 * layout-theme-colors-880.test.ts — #880 (ADR-0044 D0): a ```layout block's colours are exported as
 * theme-colour references (schemeClr + PowerPoint's lumMod/lumOff), so recolouring the theme in
 * PowerPoint recolours the block; the preview reproduces PowerPoint's luminance arithmetic.
 */
import { describe, it, expect } from "vitest";
import { applyLum, toScheme, parseColor } from "../src/engine/layout-block-color";
import { layoutBlockShapeXml } from "../src/engine/layout-block-ooxml";
import { paintLayoutBlock } from "../src/engine/layout-block-paint";
import { renderPaintToSvg } from "../src/engine/svg-writer";
import { parseLayoutBlock } from "../src/engine/layout-block-parse";

const BOX = { x: 1, y: 1, w: 8, h: 4 };
const THEME = { tx1: "1E293B", tx2: "334155", bg1: "FFFFFF", bg2: "F1F5F9", accent1: "1E2761", accent2: "4A90D9", accent3: "F59E0B", accent4: "10B981", accent5: "EF4444", accent6: "8B5CF6" };
const SRC = `<div style="background:color-mix(in srgb, var(--accent1) 12%, white); border:2px solid var(--accent2); padding:20px; display:flex; gap:12px">
  <icon name="rocket" style="color:var(--accent1); width:48px"/>
  <p>本文の<span style="color:color-mix(in srgb, var(--accent5) 70%, black)">一部</span></p>
</div>`;

describe("PowerPoint luminance arithmetic (lumMod/lumOff in HSL)", () => {
  it("is HSL lightness scaling: L' = L*lumMod + lumOff, hue and saturation kept (hand-computed values)", () => {
    // 4472C4 = H 218.4°, S 0.520, L 0.518. "Lighter 80%" (lumMod 20000 / lumOff 80000) → L 0.904; "Darker 50%" (lumMod 50000) → L 0.259.
    expect(applyLum("4472C4", 0.2, 0.8)).toBe("DAE3F3");
    expect(applyLum("4472C4", 0.5, 0)).toBe("203864");
    expect(applyLum("FFFFFF", 1, 0)).toBe("FFFFFF");
  });

  it("color-mix with white / black becomes lumMod+lumOff / lumMod; mixing two theme colours is refused", () => {
    expect(toScheme({ token: "accent1", mix: { pct: 12, with: "white" } })).toEqual({ val: "accent1", lumMod: 0.12, lumOff: 0.88 });
    expect(toScheme({ token: "accent5", mix: { pct: 70, with: "black" } })).toEqual({ val: "accent5", lumMod: 0.7 });
    expect(toScheme({ token: "primary" })).toEqual({ val: "accent1" });
    expect(parseColor("color-mix(in srgb, var(--accent1) 50%, var(--accent2))")).toBeUndefined();
    expect(parseLayoutBlock(`<div style="background:color-mix(in srgb, var(--accent1) 50%, var(--accent2))"></div>`).issues.map((i) => i.code)).toContain("color");
  });
});

describe("export: every colour is a theme reference", () => {
  it("fills, lines, icon strokes and text runs are schemeClr (tints carry lumMod/lumOff); no fixed colours remain", async () => {
    const { xml } = await layoutBlockShapeXml(SRC, BOX, { basePt: 18, themeColors: THEME });
    expect(xml).not.toMatch(/<a:srgbClr/);
    expect(xml).toContain(`<a:schemeClr val="accent1"><a:lumMod val="12000"/><a:lumOff val="88000"/></a:schemeClr>`);
    expect(xml).toContain(`<a:schemeClr val="accent2"/>`);
    expect(xml).toContain(`<a:schemeClr val="accent1"/>`);
    expect(xml).toContain(`<a:schemeClr val="tx1"/>`);
    expect(xml).toContain(`<a:schemeClr val="accent5"><a:lumMod val="70000"/></a:schemeClr>`);
  });

  it("the preview paints the hex PowerPoint computes for the same reference (R8)", () => {
    const svg = renderPaintToSvg((t) => { paintLayoutBlock(t, SRC, BOX, { basePt: 18, themeColors: THEME }); });
    expect(svg).toContain(`#${applyLum(THEME.accent1, 0.12, 0.88)}`);
    expect(svg).toContain(`#${applyLum(THEME.accent5, 0.7, 0)}`);
    expect(svg).toContain(`#${THEME.accent2}`);
  });

  it("white / black stay fixed colours (no theme slot)", async () => {
    const { xml } = await layoutBlockShapeXml(`<div style="background:var(--white); padding:8px"><p style="color:var(--black)">x</p></div>`, BOX, { basePt: 18, themeColors: THEME });
    expect(xml).toContain(`<a:srgbClr val="FFFFFF"/>`);
    expect(xml).toContain(`<a:srgbClr val="000000"/>`);
  });
});
