/**
 * deco-line.ts — a template's slanted lines, and which part of the page a turned shape covers (#1119; pure, R2).
 *
 * The preview draws a horizontal or vertical line as a thin box (template-loader's cxnToDeco). A slanted one has no box
 * of its own: the box AROUND it, filled, is a panel the template never had. So it is kept as a line from end to end.
 */
import { EMU_PER_INCH } from "./ooxml-resolve";
import { rotatePoint, type Spin } from "./ooxml-geom";

type Box = { x: number; y: number; w: number; h: number };
type Point = { x: number; y: number };

/** Lengths in inches; points are relative to the top-left corner of the DecoRect's box. */
export interface DecoLine {
  x1: number; y1: number; x2: number; y2: number;
  width: number;
  dash?: number[]; // stroke-dasharray
  cap?: "round" | "square"; // absent = flat
  heads?: { path: string; open?: boolean }[]; // arrowheads as SVG paths; `open` = stroked, not filled
}

/** A line whose ends differ by no more than this on one axis is horizontal or vertical (inches). */
const LEVEL_IN = 0.02;
const DEFAULT_WIDTH_IN = 0.02; // ≈ 1.5px at preview scale
/** PowerPoint sizes the arrowhead of a thinner line as if it were 2pt wide. */
const MIN_HEAD_WIDTH_IN = 2 / 72;

/** ECMA-376 ST_PresetLineDashVal, in multiples of the line's width. */
const DASHES: Record<string, number[]> = {
  dot: [1, 3], sysDot: [1, 1], dash: [4, 3], sysDash: [3, 1], lgDash: [8, 3],
  dashDot: [4, 3, 1, 3], sysDashDot: [3, 1, 1, 1], lgDashDot: [8, 3, 1, 3],
  sysDashDotDot: [3, 1, 1, 1, 1, 1], lgDashDotDot: [8, 3, 1, 3, 1, 3],
};
const HEAD_SCALE: Record<string, number> = { sm: 2, med: 3, lg: 5 };

const lnTag = (spPr: string): string => spPr.match(/<a:ln\b[^>]*>/)?.[0] ?? "";

/** The line's width in inches. */
export function lineWidth(spPr: string): number {
  const w = lnTag(spPr).match(/\bw="(\d+)"/)?.[1];
  return w ? parseInt(w) / EMU_PER_INCH : DEFAULT_WIDTH_IN;
}

/** The two ends of a line on the slide: it runs from its box's top-left to its bottom-right, then turns with the box. */
function lineEnds(p: Box & Spin): [Point, Point] {
  const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
  const [left, right] = p.flipH ? [p.x + p.w, p.x] : [p.x, p.x + p.w];
  const [top, bottom] = p.flipV ? [p.y + p.h, p.y] : [p.y, p.y + p.h];
  return [rotatePoint(left, top, cx, cy, p.rot), rotatePoint(right, bottom, cx, cy, p.rot)];
}

/** The upright box around a placed line. */
export function lineBounds(p: Box & Spin): Box {
  if (!p.rot) return { x: p.x, y: p.y, w: p.w, h: p.h };
  const [a, b] = lineEnds(p);
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

/** An arrowhead at `tip`, pointing along the unit vector `u`, and how much of the line it replaces. */
function arrowhead(tag: string | undefined, tip: Point, u: Point, width: number): { path: string; open?: boolean; cut: number } | undefined {
  const attr = (name: string) => tag?.match(new RegExp(`\\b${name}="(\\w+)"`))?.[1];
  const type = attr("type");
  if (!type || type === "none") return undefined;
  const unit = Math.max(width, MIN_HEAD_WIDTH_IN);
  const len = unit * (HEAD_SCALE[attr("len") ?? "med"] ?? 3), half = (unit * (HEAD_SCALE[attr("w") ?? "med"] ?? 3)) / 2;
  const n = (v: number) => Math.round(v * 1e4) / 1e4;
  /** `along` = back from the tip, `side` = to its right. */
  const at = (along: number, side: number) => `${n(tip.x - u.x * along - u.y * side)} ${n(tip.y - u.y * along + u.x * side)}`;
  if (type === "arrow") return { path: `M${at(len, half)} L${at(0, 0)} L${at(len, -half)}`, open: true, cut: 0 };
  if (type === "diamond") return { path: `M${at(-len / 2, 0)} L${at(0, half)} L${at(len / 2, 0)} L${at(0, -half)} Z`, cut: 0 };
  if (type === "oval") {
    const arc = `A${n(len / 2)} ${n(half)} ${n((Math.atan2(u.y, u.x) * 180) / Math.PI)} 1 0 `;
    return { path: `M${at(-len / 2, 0)} ${arc}${at(len / 2, 0)} ${arc}${at(-len / 2, 0)} Z`, cut: 0 };
  }
  const notch = type === "stealth" ? len * 0.6 : len;
  return { path: `M${at(0, 0)} L${at(len, half)} L${at(notch, 0)} L${at(len, -half)} Z`, cut: notch * 0.9 };
}

/** The decoration for a placed line, or undefined when it is horizontal or vertical (drawn as a thin box). */
export function slantedLine(spPr: string, placed: Box & Spin, color: string): (Box & { color: string; line: DecoLine }) | undefined {
  const box = lineBounds(placed);
  if (Math.min(box.w, box.h) <= LEVEL_IN) return undefined;
  const [a, b] = lineEnds(placed).map((p) => ({ x: p.x - box.x, y: p.y - box.y }));
  const width = lineWidth(spPr);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const head = arrowhead(spPr.match(/<a:headEnd\b[^>]*>/)?.[0], a, { x: -u.x, y: -u.y }, width);
  const tail = arrowhead(spPr.match(/<a:tailEnd\b[^>]*>/)?.[0], b, u, width);
  const cutA = Math.min(head?.cut ?? 0, len / 2), cutB = Math.min(tail?.cut ?? 0, len / 2);
  const heads = [head, tail].filter((h) => h !== undefined).map(({ path, open }) => ({ path, ...(open ? { open } : {}) }));
  const dash = DASHES[spPr.match(/<a:prstDash val="(\w+)"/)?.[1] ?? ""];
  const cap = { rnd: "round" as const, sq: "square" as const }[lnTag(spPr).match(/\bcap="(\w+)"/)?.[1] ?? ""];
  return {
    ...box, color,
    line: {
      x1: a.x + u.x * cutA, y1: a.y + u.y * cutA, x2: b.x - u.x * cutB, y2: b.y - u.y * cutB, width,
      ...(dash ? { dash: dash.map((d) => d * width) } : {}),
      ...(cap ? { cap } : {}),
      ...(heads.length ? { heads } : {}),
    },
  };
}

// ── What a decoration covers ──

export type DecoBox = Box & { rot?: number; line?: DecoLine; hollow?: boolean; alpha?: number };

/** Whether the decoration is a surface at all: not a line, not a bare outline, not mostly see-through. */
export const isSurface = (d: Pick<DecoBox, "line" | "hollow" | "alpha">): boolean => !d.line && !d.hollow && (d.alpha ?? 1) >= 0.5;

/** A point of the slide in the shape's own box before it was turned. */
export function unturn(d: DecoBox, x: number, y: number): Point {
  return d.rot ? rotatePoint(x, y, d.x + d.w / 2, d.y + d.h / 2, -d.rot) : { x, y };
}

/** Whether the point lies in the shape's (turned) box. What is no surface holds nothing. */
export function decoHolds(d: DecoBox, x: number, y: number): boolean {
  const p = unturn(d, x, y);
  return isSurface(d) && p.x >= d.x && p.x <= d.x + d.w && p.y >= d.y && p.y <= d.y + d.h;
}

const GRID = 24;

/** The area of `box` under the shape: exact for an upright shape, counted on a grid for a turned one. */
export function decoOverlap(d: DecoBox, box: Box): number {
  if (!isSurface(d)) return 0;
  if (!d.rot) {
    const w = Math.min(d.x + d.w, box.x + box.w) - Math.max(d.x, box.x);
    const h = Math.min(d.y + d.h, box.y + box.h) - Math.max(d.y, box.y);
    return w > 0 && h > 0 ? w * h : 0;
  }
  let hits = 0;
  for (let i = 0; i < GRID; i++) {
    for (let j = 0; j < GRID; j++) if (decoHolds(d, box.x + (box.w * (i + 0.5)) / GRID, box.y + (box.h * (j + 0.5)) / GRID)) hits++;
  }
  return (hits / GRID ** 2) * box.w * box.h;
}
