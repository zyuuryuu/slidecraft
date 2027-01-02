/**
 * body-arrange.ts — #855 (ADR-0044 D2, owner request 2026-12-19): how body TEXT and ONE visual (table /
 * diagram / image) share a single body region, beyond the template's 2-column layout (side by side).
 *
 * - "side":  text | figure, equal columns — what a 2-column layout gives (kept as the reference shape).
 * - "stack": text on top at its measured height, the figure takes the rest of the height below.
 * - "fill":  text is the main content; the figure goes wherever the most space is left — below the text
 *            when the text is short, beside a narrowed text column when the text is long. Candidates are
 *            scored by the area of the figure as actually drawn (aspect-fitted), so a wide table goes
 *            below and a tall diagram goes beside.
 *
 * A figure with a natural HEIGHT (a table: its rows' estimated height at a given width) gets the whole space too, and
 * `drawn` is the height it needs there: the table itself decides how much of a roomy box it takes, with larger text
 * (table-layout.tableFit), instead of being held at its smallest size (#1324).
 *
 * The planner is pure geometry; measuring is the caller's (body-arrange-layout: the same wrap estimate as
 * everywhere, R8). Pure logic (R2).
 */

export type ArrangeMode = "side" | "stack" | "fill";
type Box = { x: number; y: number; w: number; h: number };

export interface ArrangeInput {
  /** The single body region (inches). */
  box: Box;
  /** Height (inches) the body text needs at a given width. */
  textHeight: (w: number) => number;
  /** Figure's intrinsic w/h (image: measured; diagram: laid out). Absent = it stretches to any box. */
  aspect?: number;
  /** Height (inches) the figure needs at a given width (a table). Wins over `aspect`. */
  naturalHeight?: (w: number) => number;
  gap?: number;
}

export interface Arranged {
  mode: ArrangeMode;
  text: Box;
  figure: Box;
  /** Where the figure is drawn inside `figure` (aspect-fitted, centred). */
  drawn: Box;
  /** Problems the caller should surface as diagnostics (never silently squeeze). */
  issues: string[];
}

/** Smallest useful figure, as a share of the region's shorter side. */
export const MIN_FIGURE_SHARE = 0.3;
const TEXT_SHARES = [0.5, 0.58, 0.66] as const; // narrowed text column widths tried by "fill"
export const TEXT_OVERFLOW = "本文が枠の高さに収まりません（本文を減らすか、横並びにしてください）";
export const FIGURE_CRAMPED = "図に使える余白が小さすぎます（本文を減らすか、横並びにしてください）";

function fit(box: Box, aspect?: number): Box {
  if (!aspect || box.w <= 0 || box.h <= 0) return box;
  const w = Math.min(box.w, box.h * aspect);
  const h = w / aspect;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/** The figure's box (the whole space left for it) and the box it is drawn in there: its natural height from the top
 *  (capped by the space), or aspect-fitted. */
function place(i: ArrangeInput, space: Box): { figure: Box; drawn: Box } {
  if (!i.naturalHeight) return { figure: space, drawn: fit(space, i.aspect) };
  return { figure: space, drawn: { ...space, h: Math.min(space.h, i.naturalHeight(space.w)) } };
}

interface Cand extends Arranged { textFits: boolean; figFits: boolean }

function stack(i: ArrangeInput, gap: number): Cand {
  const need = i.textHeight(i.box.w);
  const th = Math.min(need, i.box.h);
  const text = { x: i.box.x, y: i.box.y, w: i.box.w, h: th };
  const space = { x: i.box.x, y: i.box.y + th + gap, w: i.box.w, h: Math.max(i.box.h - th - gap, 0) };
  const p = place(i, space);
  const figFits = !i.naturalHeight || i.naturalHeight(space.w) <= space.h + 1e-6;
  return { mode: "stack", text, ...p, issues: [], textFits: need <= i.box.h + 1e-6, figFits };
}

function side(i: ArrangeInput, gap: number, share: number): Cand {
  const tw = (i.box.w - gap) * share;
  const text = { x: i.box.x, y: i.box.y, w: tw, h: i.box.h };
  const space = { x: i.box.x + tw + gap, y: i.box.y, w: i.box.w - tw - gap, h: i.box.h };
  const p = place(i, space);
  const figFits = !i.naturalHeight || i.naturalHeight(space.w) <= space.h + 1e-6;
  return { mode: "side", text, ...p, issues: [], textFits: i.textHeight(tw) <= i.box.h + 1e-6, figFits };
}

const area = (b: Box) => b.w * b.h;

export function arrangeBody(i: ArrangeInput, mode: ArrangeMode): Arranged {
  const gap = i.gap ?? 0.2;
  let c: Cand;
  if (mode === "side") c = side(i, gap, 0.5);
  else if (mode === "stack") c = stack(i, gap);
  else {
    // fill: among the candidates where both the text and the figure fit (else where the text fits, else
    // all), the largest drawn figure wins; ties (within 5%) keep the earlier: stack, then the widest text
    // column — text is the main content.
    const cands = [stack(i, gap), ...TEXT_SHARES.map((s) => side(i, gap, s)).reverse()];
    const both = cands.filter((x) => x.textFits && x.figFits);
    const text = cands.filter((x) => x.textFits);
    const pool = both.length ? both : text.length ? text : cands;
    c = pool.reduce((best, x) => (area(x.drawn) > area(best.drawn) * 1.05 ? x : best));
  }
  const issues: string[] = [];
  if (!c.textFits) issues.push(TEXT_OVERFLOW);
  // A natural-height figure that does not fit is the table's own diagnostic (table-overflow on its box).
  // #946: a figure drawn across the region's full width cannot get any larger there, however flat it is —
  // less text would not help and side by side would halve it. (A figure as wide as a COLUMN still counts:
  // the text took the rest.) Whether its labels are readable is diagram-node-shrink's judgment.
  const minSide = Math.min(i.box.w, i.box.h) * MIN_FIGURE_SHARE;
  // Only a figure of known shape, in space that exists, is really drawn at `drawn` (otherwise it is the bare space).
  const fullWidth = !!i.aspect && c.drawn.h > 0 && c.drawn.w >= i.box.w - 1e-6;
  if (!i.naturalHeight && !fullWidth && Math.min(c.drawn.w, c.drawn.h) < minSide) issues.push(FIGURE_CRAMPED);
  return { mode: mode === "fill" ? "fill" : c.mode, text: c.text, figure: c.figure, drawn: c.drawn, issues };
}
