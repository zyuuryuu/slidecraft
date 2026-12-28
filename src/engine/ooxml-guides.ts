/**
 * ooxml-guides.ts — the shape guides of DrawingML (ECMA-376 Part 1, 20.1.9.11): named values computed by formulas such
 * as "* / w adj 100000", in which a freeform may write its points (pure, R2).
 */
const RAD = Math.PI / 180 / 60000; // angles are 60000ths of a degree

const OPS: Record<string, (x: number, y: number, z: number) => number> = {
  val: (x) => x,
  "*/": (x, y, z) => (z ? (x * y) / z : 0),
  "+-": (x, y, z) => x + y - z,
  "+/": (x, y, z) => (z ? (x + y) / z : 0),
  "?:": (x, y, z) => (x > 0 ? y : z),
  abs: (x) => Math.abs(x),
  max: (x, y) => Math.max(x, y),
  min: (x, y) => Math.min(x, y),
  mod: (x, y, z) => Math.hypot(x, y, z),
  pin: (x, y, z) => (y < x ? x : y > z ? z : y),
  sqrt: (x) => Math.sqrt(Math.max(0, x)),
  sin: (x, y) => x * Math.sin(y * RAD),
  cos: (x, y) => x * Math.cos(y * RAD),
  tan: (x, y) => x * Math.tan(y * RAD),
  at2: (x, y) => Math.atan2(y, x) / RAD,
  cat2: (x, y, z) => x * Math.cos(Math.atan2(z, y)),
  sat2: (x, y, z) => x * Math.sin(Math.atan2(z, y)),
};

/** The names every shape of `w`×`h` knows. */
function builtins(w: number, h: number): Map<string, number> {
  const ss = Math.min(w, h), cd = 21600000;
  const m = new Map<string, number>([
    ["l", 0], ["t", 0], ["r", w], ["b", h], ["w", w], ["h", h], ["hc", w / 2], ["vc", h / 2], ["ss", ss], ["ls", Math.max(w, h)],
    ["cd2", cd / 2], ["cd4", cd / 4], ["cd8", cd / 8], ["3cd4", (3 * cd) / 4], ["3cd8", (3 * cd) / 8], ["5cd8", (5 * cd) / 8], ["7cd8", (7 * cd) / 8],
  ]);
  for (const n of [2, 3, 4, 5, 6, 8, 10, 12, 16, 32]) { m.set(`wd${n}`, w / n); m.set(`hd${n}`, h / n); m.set(`ssd${n}`, ss / n); }
  return m;
}

/** Evaluates `guides` ([name, formula], in order) for a shape of `w`×`h`; the result reads a name or a plain number. */
export function guideValues(guides: readonly (readonly [string, string])[], w: number, h: number): (ref: string) => number {
  const known = builtins(w, h);
  const read = (ref: string | undefined): number => (ref === undefined ? 0 : known.get(ref) ?? (Number(ref) || 0));
  for (const [name, fmla] of guides) {
    const [op, x, y, z] = fmla.trim().split(/\s+/);
    known.set(name, OPS[op]?.(read(x), read(y), read(z)) ?? 0);
  }
  return read;
}

/** The <a:gd> entries of a fragment, in order. */
export const guidesIn = (xml: string): [string, string][] =>
  [...xml.matchAll(/<a:gd\b(?=[^>]*\bname="([^"]*)")(?=[^>]*\bfmla="([^"]*)")[^>]*>/g)].map((m) => [m[1], m[2]]);
