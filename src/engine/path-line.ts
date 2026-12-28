/**
 * path-line.ts — how PowerPoint draws the line of a free-form outline: its preset dashes, its arrowheads and
 * where the line stops under them. PowerPoint is the reference (ADR-0044 D0); the PPTX export writes the preset's
 * name, and the SVG preview draws the same pattern and head from the numbers here (R8). Pure (R2).
 */
import type { LineSpec } from "./draw-target";
import type { PathSeg } from "./svg-path-geom";

/** `<a:prstDash>` values used here → dash/gap lengths in line widths (ECMA-376 ST_PresetLineDashVal). */
export const DASH_PATTERN = {
  sysDot: [1, 1], dot: [1, 3], sysDash: [3, 1], dash: [4, 3], lgDash: [8, 3], dashDot: [4, 3, 1, 3], lgDashDot: [8, 3, 1, 3],
} as const;
export type DashPreset = keyof typeof DASH_PATTERN;

/** `<a:headEnd>` / `<a:tailEnd>`: a filled triangle or a dot. */
export type LineEnd = "triangle" | "oval";

export interface PathLine extends LineSpec {
  preset?: DashPreset;
  /** 0–1; absent = opaque. */
  opacity?: number;
  start?: LineEnd;
  end?: LineEnd;
}

/** A shape PowerPoint has by name: exported as that preset, not as a free-form outline. `line` runs from the first
 *  point to the last. */
export interface NativeShape { geom: "rect" | "roundRect" | "ellipse" | "line" | "custom"; radius?: number }

export interface PathOpts {
  fill: string | null;
  fillOpacity?: number;
  line?: PathLine;
  /** Round caps/joins (line icons). */
  round?: boolean;
  /** Set for a drawing's shapes: flat caps, mitred joins, and the preset shape to export. */
  native?: NativeShape;
}

/** The preset nearest to an SVG `stroke-dasharray`, given in line widths. */
export function dashPreset(widths: readonly number[]): DashPreset {
  const [on, off = on] = widths;
  if (widths.length >= 4) return Math.max(on, widths[2]) > 6 ? "lgDashDot" : "dashDot";
  if (on <= 1.5) return off >= 2 ? "dot" : "sysDot";
  if (on <= 3.5) return off >= 1.5 ? "dash" : "sysDash";
  return on <= 6 ? "dash" : "lgDash";
}

/** PowerPoint sizes the head of a hairline as if the line were 2pt wide. */
const HEAD_MIN_PT = 2;
/** From this width on, the small head (2 line widths) is used: 3 widths would swallow a thick block arrow. */
const THICK_PT = 8;
export const headSize = (widthPt: number): "sm" | "med" => (widthPt >= THICK_PT ? "sm" : "med");
/** Length and width of the head in points. */
export const headPt = (widthPt: number): number => Math.max(widthPt, HEAD_MIN_PT) * (headSize(widthPt) === "sm" ? 2 : 3);

export type Pt = { x: number; y: number };
export type Head = { kind: "triangle"; points: [Pt, Pt, Pt] } | { kind: "oval"; at: Pt; r: number };

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const mix = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** One straight or cubic piece, by its points (2 or 4). */
type Piece = Pt[];
const isOpen = (segs: readonly PathSeg[]) => !segs.some((g) => g.op === "Z");

function piecesOf(segs: readonly PathSeg[]): Piece[][] {
  const out: Piece[][] = [];
  let at: Pt = { x: 0, y: 0 };
  for (const g of segs) {
    if (g.op === "Z") continue;
    if (g.op === "M") out.push([]);
    else out[out.length - 1]?.push(g.op === "L" ? [at, { x: g.x, y: g.y }] : [at, { x: g.x1, y: g.y1 }, { x: g.x2, y: g.y2 }, { x: g.x, y: g.y }]);
    at = { x: g.x, y: g.y };
  }
  return out.filter((p) => p.length > 0);
}
const reversed = (ps: Piece[]): Piece[] => ps.map((p) => [...p].reverse()).reverse();

/** The first part of a piece, up to t (de Casteljau). */
function upTo(p: Piece, t: number): Piece {
  const out = [p[0]];
  for (let row = p; row.length > 1;) { row = row.slice(1).map((q, i) => mix(row[i], q, t)); out.push(row[0]); }
  return out;
}

/** Take `len` off the end of the pieces: what is left, and the point the head's base is centred on. */
function cutEnd(ps: Piece[], len: number): { rest: Piece[]; base: Pt } {
  const last = ps[ps.length - 1];
  const tip = last[last.length - 1];
  for (let i = ps.length - 1; i >= 0; i--) {
    if (dist(ps[i][0], tip) < len) continue;
    let lo = 0, hi = 1; // distance to the tip falls from >= len to 0 along the piece
    for (let k = 0; k < 30; k++) {
      const t = (lo + hi) / 2, cut = upTo(ps[i], t);
      if (dist(cut[cut.length - 1], tip) >= len) lo = t; else hi = t;
    }
    const kept = upTo(ps[i], lo);
    return { rest: [...ps.slice(0, i), kept], base: kept[kept.length - 1] };
  }
  return { rest: [], base: ps[0][0] }; // shorter than its own head
}

function triangle(tip: Pt, base: Pt, size: number): Head {
  const d = dist(tip, base) || 1;
  const ux = (tip.x - base.x) / d, uy = (tip.y - base.y) / d;
  const b = { x: tip.x - ux * size, y: tip.y - uy * size };
  return { kind: "triangle", points: [tip, { x: b.x - uy * size / 2, y: b.y + ux * size / 2 }, { x: b.x + uy * size / 2, y: b.y - ux * size / 2 }] };
}

/** The outline with its ends cut back under the arrowheads, and the heads, in inches. A closed outline has none. */
export function withHeads(segs: readonly PathSeg[], line: PathLine): { segs: PathSeg[]; heads: Head[] } {
  if ((!line.start && !line.end) || !isOpen(segs)) return { segs: [...segs], heads: [] };
  const size = headPt(line.width) / 72;
  const heads: Head[] = [];
  const end = (ps: Piece[], kind: LineEnd | undefined): Piece[] => {
    if (!kind || ps.length === 0) return ps;
    const last = ps[ps.length - 1], tip = last[last.length - 1];
    if (kind === "oval") { heads.push({ kind, at: tip, r: size / 2 }); return ps; }
    const cut = cutEnd(ps, size);
    heads.push(triangle(tip, cut.base, size));
    return cut.rest;
  };
  const out = piecesOf(segs).flatMap((ps): PathSeg[] => {
    const kept = reversed(end(reversed(end(ps, line.end)), line.start));
    if (kept.length === 0) return [];
    return [{ op: "M", ...kept[0][0] }, ...kept.map((p): PathSeg => (p.length === 2 ? { op: "L", ...p[1] } : { op: "C", x1: p[1].x, y1: p[1].y, x2: p[2].x, y2: p[2].y, ...p[3] }))];
  });
  return { segs: out, heads };
}

/** The outline as closed rings of points (curves sampled), for hit tests. */
export function ringsOf(segs: readonly PathSeg[], steps = 12): Pt[][] {
  return piecesOf(segs).map((ps) => [ps[0][0], ...ps.flatMap((p) => (p.length === 2 ? [p[1]] : Array.from({ length: steps }, (_, i) => { const c = upTo(p, (i + 1) / steps); return c[c.length - 1]; })))]);
}

/** Even-odd test of a point against the rings. */
export function insideRings(rings: readonly Pt[][], p: Pt): boolean {
  let hit = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      if (r[i].y > p.y !== r[j].y > p.y && p.x < ((r[j].x - r[i].x) * (p.y - r[i].y)) / (r[j].y - r[i].y) + r[i].x) hit = !hit;
    }
  }
  return hit;
}
