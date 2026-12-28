/**
 * ooxml-color-mods.ts — what a colour's children (<a:tint>, <a:shade>, <a:lumMod>, <a:lumOff>) do to it. Office
 * templates write their grey footer as "tx1, tint 75%"; read without the tint it is plain black (#1091). Pure (R2).
 *
 * tint / shade mix toward white / black in linear light, as PowerPoint does (black at tint 75% = 898989, the value
 * PowerPoint itself writes when it flattens that colour). lumMod / lumOff work on HSL luminance (applyLum).
 */
import { applyLum } from "./layout-block-color";

export interface ColorMod { kind: "tint" | "shade" | "lumMod" | "lumOff"; amount: number }

/** The mods written inside one colour element, in document order (they apply in that order). */
export function parseColorMods(children: string): ColorMod[] {
  return [...children.matchAll(/<a:(tint|shade|lumMod|lumOff) val="(-?\d+)"/g)].map((m) => ({ kind: m[1] as ColorMod["kind"], amount: Number(m[2]) / 100000 }));
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

function mixLinear(hex: string, f: (linear: number) => number): string {
  return [0, 2, 4]
    .map((i) => toSrgb(Math.min(1, Math.max(0, f(toLinear(parseInt(hex.slice(i, i + 2), 16) / 255))))))
    .map((c) => Math.round(c * 255).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

export function applyColorMods(hex: string, mods: readonly ColorMod[]): string {
  return mods.reduce((c, { kind, amount }) => {
    if (kind === "tint") return mixLinear(c, (l) => l * amount + (1 - amount));
    if (kind === "shade") return mixLinear(c, (l) => l * amount);
    return kind === "lumMod" ? applyLum(c, amount) : applyLum(c, 1, amount);
  }, hex);
}
