/**
 * table-scale.ts — the colours that stand for values in a table (ADR-0052): the shades of a colour scale, and the one
 * colour the in-row bars and the drawn ratings use. Every colour is a theme colour with PowerPoint's own brightness
 * change, so another template recolours it. Changes are green and red on every template, as in a waterfall chart. Pure (R2).
 */
import { applyLum, type SchemeSpec } from "./layout-block-color";
import { colorDistance, CRIT_DISTINCT } from "./series-colors";
import { areChanges } from "./table-values";
import { CHANGE_DOWN, CHANGE_UP, contrast, mix } from "./table-colors";

/** A colour as the preview draws it, and as PowerPoint refers to it (absent = a fixed colour). */
export interface CellColor { hex: string; scheme?: SchemeSpec }

const NEUTRAL = "64748B"; // negatives beside a theme colour the author named: another direction, neither good nor bad
const NEUTRAL_BESIDE_GRAY = "B08D57";
const VISIBLE = 3; // contrast of a bar, a circle or the strongest shade with the rows
const READABLE = 4.5;
const GRAY_APART = 2; // contrast between the good and the bad colour: they differ in a black and white print too
const PALEST = 0.12; // how much of the colour the lowest value keeps

const ABOVE_ROWS = 1.12;

const round = (v: number) => Math.round(v * 1000) / 1000;
const grayish = (hex: string) => {
  const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return Math.max(...rgb) - Math.min(...rgb) < 40;
};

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

/** Which end of the values is the good one, as the line says (`good=low`). */
export type GoodEnd = "high" | "low" | undefined;

// From the good end to the bad one. Each step also differs more from the rows than the one before, so that the bad end
// is found without telling red from green.
const JUDGED_ON_LIGHT = ["CDEFDC", "F6B26B", "C62828"];
const JUDGED_ON_DARK = ["1F5A3D", "9A6B1F", "FF8A80"];

/** The shade of a judged amount: `t` as in shadeColor. */
export function judgedShade(good: "high" | "low", t: number, base: string): CellColor {
  const [best, middle, worst] = onDark(base) ? JUDGED_ON_DARK : JUDGED_ON_LIGHT;
  const bad = good === "low" ? t : 1 - t;
  return { hex: bad <= 0.5 ? mix(best, middle, bad * 2) : mix(middle, worst, bad * 2 - 1) };
}

/** Green and red as drawn on the `bases`: the green just strong enough to be seen, the red clearly deeper (on a dark
 *  table: brighter), so that the bad ones stand out without telling the hues apart. */
export function judgedColors(...bases: string[]): { good: string; bad: string } {
  const [near, far] = onDark(bases[0]) ? ["000000", "FFFFFF"] : ["FFFFFF", "000000"];
  const least = (c: string) => Math.min(...bases.map((b) => contrast(c, b)));
  const steps = Array.from({ length: 19 }, (_, i) => i * 0.05);
  const greens = steps.flatMap((t) => [mix(CHANGE_UP, near, t), mix(CHANGE_UP, far, t)]).sort((a, b) => least(a) - least(b));
  const good = greens.find((c) => least(c) >= VISIBLE) ?? greens[greens.length - 1];
  const reds = steps.map((t) => mix(CHANGE_DOWN, far, t));
  return { good, bad: reds.find((c) => least(c) >= VISIBLE && contrast(c, good) >= GRAY_APART && least(c) > least(good)) ?? reds[reds.length - 1] };
}

/** A green or a red where it lies on another fill (a highlighted row): itself where it is seen, else brighter / deeper. */
export function judgedOn(color: CellColor, base: string): CellColor {
  const far = onDark(base) ? "FFFFFF" : "000000";
  const steps = Array.from({ length: 19 }, (_, i) => mix(color.hex, far, i * 0.05));
  return { hex: steps.find((c) => contrast(c, base) >= VISIBLE) ?? steps[steps.length - 1] };
}

// Contrast with the rows, from the smallest change to the largest. The strongest good one stays paler than a middling bad
// one, so that a black and white print shows where the bad ones are.
const GOOD_CHANGE = [1.12, 1.8];
const BAD_CHANGE = [1.25, 6.5];

/** The shade of a cell that says a change; `t` as in shadeColor, `base` = the rows. */
export function changeShade(t: number, bad: boolean, base: string): CellColor {
  const [from, to] = bad ? BAD_CHANGE : GOOD_CHANGE;
  const hue = bad ? CHANGE_DOWN : CHANGE_UP;
  const far = onDark(base) ? "FFFFFF" : "000000";
  const steps = Array.from({ length: 101 }, (_, i) => mix(base, hue, i / 100)).concat(Array.from({ length: 60 }, (_, i) => mix(hue, far, (i + 1) / 100)));
  const wanted = from * (to / from) ** t;
  return { hex: steps.find((c) => contrast(c, base) >= wanted) ?? steps[steps.length - 1] };
}

/** The first of `accents` that nobody takes for the green or the red beside it, else a gray: amounts in a table that judges. */
export const amountColor = (accents: readonly CellColor[], paper: string): CellColor => {
  const { good, bad } = judgedColors(paper);
  return accents.find((a) => [CHANGE_UP, CHANGE_DOWN, good, bad].every((c) => colorDistance(a.hex, c) >= CRIT_DISTINCT)) ?? { hex: NEUTRAL };
};

/** The two colours of a scale or of a line of bars. Changes are green above zero and red below, whatever the template: its
 *  own green or red would say the opposite on another one. Where the line names a colour (`named`), up is not simply good
 *  (costs, say): that colour above, a gray below; `good=low` turns green and red round instead. Plain amounts take `accent`.
 *  `on` = the fills they are drawn on. */
export function directionColors(accent: CellColor, named: boolean, good: GoodEnd, cells: Parameters<typeof areChanges>[0], on: readonly string[]): { above: CellColor; below: CellColor; fixed: boolean } {
  if ((good || !named) && areChanges(cells)) {
    const c = judgedColors(...on);
    const [above, below] = good === "low" ? [c.bad, c.good] : [c.good, c.bad];
    return { above: { hex: above }, below: { hex: below }, fixed: true };
  }
  return { above: accent, below: { hex: grayish(accent.hex) ? NEUTRAL_BESIDE_GRAY : NEUTRAL }, fixed: false };
}

/** The shade for `t` (0 = lowest, 1 = highest): from near the rows' own brightness to strongColor. */
export function shadeColor(color: CellColor, t: number, base: string): CellColor {
  const [m, o] = strongStep(color, base);
  const at = (p: number) => (onDark(base) ? lum(color, m * p, o * p) : lum(color, m * p, o * p + 1 - p));
  // On a dark table the lowest shade starts above the rows' own brightness: a darker cell reads as a hole.
  const starts = Array.from({ length: 9 }, (_, i) => PALEST + i * 0.05);
  const palest = onDark(base) ? starts.find((p) => contrast(at(p).hex, "000000") >= ABOVE_ROWS * contrast(base, "000000")) ?? starts[starts.length - 1] : PALEST;
  return at(palest + (1 - palest) * t);
}

const QUIET = 0.35; // how much of its strength a bar beside a highlighted row keeps, where that is enough to be seen
const QUIET_GRAY = 0.45; // how much gray goes into a green or a red there

/** A bar that steps back beside a highlighted row but is still seen on every one of the `bases`: a paler (on a dark table:
 *  darker) shade of the colour. A `judged` one, green or red, is grayed at its own brightness instead: it keeps its
 *  contrast with the rows, and the distance between good and bad. */
export function quietColor(color: CellColor, judged: boolean, ...bases: string[]): CellColor {
  const dark = onDark(bases[0]);
  if (judged) {
    const own = contrast(color.hex, "000000");
    const grays = Array.from({ length: 256 }, (_, i) => mix(color.hex, i.toString(16).padStart(2, "0").repeat(3), QUIET_GRAY));
    const hex = dark ? grays.find((g) => contrast(g, "000000") >= own) : grays.reverse().find((g) => contrast(g, "000000") <= own);
    return { hex: hex ?? color.hex };
  }
  const [m, o] = strongStep(color, ...bases);
  const at = (p: number) => (dark ? lum(color, m * p, o * p) : lum(color, m * p, o * p + 1 - p));
  const shades = Array.from({ length: 14 }, (_, i) => at(Math.min(1, QUIET + i * 0.05)));
  return shades.find((c) => bases.every((b) => contrast(c.hex, b) >= VISIBLE)) ?? shades[shades.length - 1];
}

/** The text on a shade: the rows' text colour or its opposite where readable, else plain white or black. */
export function textOn(fill: string, ink: CellColor, paper: CellColor): CellColor {
  const own = [ink, paper].find((c) => contrast(c.hex, fill) >= READABLE);
  return own ?? { hex: contrast("FFFFFF", fill) >= contrast("000000", fill) ? "FFFFFF" : "000000" };
}

/** Where each value lies on the scale: `t` 0..1, and whether it is drawn as a negative. Mixed or all-negative values are
 *  measured from zero, so that both directions compare; positive ones from the lowest to the highest, words (`top` = topStep)
 *  over their whole scale. */
export function scaleSteps(values: readonly (number | undefined)[], top?: number): ({ t: number; negative: boolean } | undefined)[] {
  const known = values.filter((v): v is number => v !== undefined);
  const [min, max] = top ? [0, top] : [Math.min(...known), Math.max(...known)];
  const far = Math.max(Math.abs(min), Math.abs(max));
  return values.map((v) => {
    if (v === undefined) return undefined;
    if (min < 0) return { t: Math.abs(v) / far, negative: v < 0 };
    return { t: max > min ? (v - min) / (max - min) : 0.5, negative: false };
  });
}
