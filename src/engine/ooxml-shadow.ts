/**
 * ooxml-shadow.ts — the outer shadow of a template's shape or picture (#1163; pure, R2). Inner shadows, glows and
 * reflections are not drawn.
 */
import { EMU_PER_INCH, parseColorRef, resolveColor } from "./ooxml-resolve";
import { rotatePoint } from "./ooxml-geom";

/** Inches on the slide; `color` = RRGGBBAA. */
export interface DecoShadow { x: number; y: number; blur: number; color: string }

const n = (v: number) => Math.round(v * 1e4) / 1e4 + 0; // + 0: no "-0"

/** `rot` = how far the shape is turned; its shadow turns with it unless rotWithShape="0". */
export function outerShadow(spPr: string, theme: Record<string, string>, rot: number): DecoShadow | undefined {
  const xml = spPr.match(/<a:outerShdw\b[\s\S]*?<\/a:outerShdw>/)?.[0];
  const color = xml && resolveColor(parseColorRef(xml), { theme });
  if (!xml || !color) return undefined;
  const open = xml.slice(0, xml.indexOf(">"));
  const at = (k: string) => Number(open.match(new RegExp(`\\b${k}="(-?\\d+)"`))?.[1] ?? 0);
  const alpha = Number(xml.match(/<a:alpha val="(\d+)"/)?.[1] ?? 100000) / 100000;
  if (!alpha) return undefined;
  const turn = at("dir") / 60000 + (/\brotWithShape="(?:0|false)"/.test(open) ? 0 : rot);
  const p = rotatePoint(at("dist") / EMU_PER_INCH, 0, 0, 0, turn);
  return { x: n(p.x), y: n(p.y), blur: n(at("blurRad") / EMU_PER_INCH), color: color + Math.round(alpha * 255).toString(16).padStart(2, "0").toUpperCase() };
}
