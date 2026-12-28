/**
 * table-scale.ts — the colours that stand for values in a table (ADR-0052): the shades of a colour scale, and the one
 * colour the in-row bars and the drawn ratings use. Every colour is a theme colour with PowerPoint's own brightness
 * change, so another template recolours it; a negative value is red, as in a waterfall chart. Pure (R2).
 */
import { applyLum, type SchemeSpec } from "./layout-block-color";
import { contrast } from "./table-colors";

/** A colour as the preview draws it, and as PowerPoint refers to it (absent = a fixed colour). */
export interface CellColor { hex: string; scheme?: SchemeSpec }

const NEGATIVE = "D64545";
const NEUTRAL = "64748B"; // negatives beside a theme colour that is red itself
const VISIBLE = 3; // contrast of a bar, a circle or the strongest shade with the rows
const READABLE = 4.5;
const PALEST = 0.12; // how much of the colour the lowest value keeps

const round = (v: number) => Math.round(v * 1000) / 1000;
const hue = (hex: string): number | undefined => {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [max, d] = [Math.max(r, g, b), Math.max(r, g, b) - Math.min(r, g, b)];
  if (d < 40) return undefined;
  return ((max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360;
};
const reddish = (hex: string) => { const h = hue(hex); return h !== undefined && (h < 25 || h > 335); };

const onDark = (base: string) => contrast(base, "FFFFFF") > contrast(base, "000000");

/** `color` with PowerPoint's brightness change. */
function lum(color: CellColor, lumMod: number, lumOff: number): CellColor {
  const [m, o] = [round(lumMod), round(lumOff)];
  if (m === 1 && o === 0) return color;
  const hex = applyLum(color.hex, m, o);
  return color.scheme ? { hex, scheme: { val: color.scheme.val, lumMod: m, ...(o ? { lumOff: o } : {}) } } : { hex };
}

/** How far `color` has to go deeper (on a dark table: lighter) to stand out from every one of the `bases`. */
function strongStep(color: CellColor, ...bases: string[]): [lumMod: number, lumOff: number] {
  const steps: [number, number][] = onDark(bases[0]) ? [[1, 0], [0.75, 0.25], [0.55, 0.45], [0.35, 0.65]] : [[1, 0], [0.75, 0], [0.5, 0], [0.35, 0]];
  return steps.find(([m, o]) => bases.every((base) => contrast(lum(color, m, o).hex, base) >= VISIBLE)) ?? steps[steps.length - 1];
}

/** The colour itself where it stands out from all the fills it is drawn on, else a deeper / lighter one: bars, circles, the
 *  highest value. */
export const strongColor = (color: CellColor, ...bases: string[]): CellColor => lum(color, ...strongStep(color, ...bases));

/** What a negative value is drawn in beside `color` (a theme colour, unchanged). */
export const negativeOf = (color: CellColor): CellColor => ({ hex: reddish(color.hex) ? NEUTRAL : NEGATIVE });

/** The shade for `t` (0 = lowest, 1 = highest): from near the rows' own brightness to strongColor. */
export function shadeColor(color: CellColor, t: number, base: string): CellColor {
  const [m, o] = strongStep(color, base);
  const p = PALEST + (1 - PALEST) * t;
  return onDark(base) ? lum(color, m * p, o * p) : lum(color, m * p, o * p + 1 - p);
}

/** The text on a shade: the rows' text colour or its opposite where readable, else plain white or black. */
export function textOn(fill: string, ink: CellColor, paper: CellColor): CellColor {
  const own = [ink, paper].find((c) => contrast(c.hex, fill) >= READABLE);
  return own ?? { hex: contrast("FFFFFF", fill) >= contrast("000000", fill) ? "FFFFFF" : "000000" };
}

/** Where each value lies on the scale: `t` 0..1, and whether it is drawn as a negative. Mixed or all-negative values are
 *  measured from zero, so that both directions compare; positive ones from the lowest to the highest. */
export function scaleSteps(values: readonly (number | undefined)[]): ({ t: number; negative: boolean } | undefined)[] {
  const known = values.filter((v): v is number => v !== undefined);
  const [min, max] = [Math.min(...known), Math.max(...known)];
  const far = Math.max(Math.abs(min), Math.abs(max));
  return values.map((v) => {
    if (v === undefined) return undefined;
    if (min < 0) return { t: Math.abs(v) / far, negative: v < 0 };
    return { t: max > min ? (v - min) / (max - min) : 0.5, negative: false };
  });
}
