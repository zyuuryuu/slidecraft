/**
 * body-arrange.ts — #824 spike (owner request 2026-12-19): how body TEXT and ONE figure (table / diagram /
 * image) share a single body region, beyond today's only option (the template's 2-column layout).
 *
 * - "side":  text | figure, equal columns — what a 2-column layout gives today (kept for comparison).
 * - "stack": text on top at its measured height, the figure takes the rest of the height below.
 * - "fill":  text is the main content; the figure goes wherever the most space is left — below the text
 *            when the text is short, beside a narrowed text column when the text is long. Candidates are
 *            scored by the area of the figure as actually drawn (aspect-fitted), so a wide table goes
 *            below and a tall diagram goes beside.
 *
 * The split happens INSIDE one body placeholder at read time, so it needs no new template layout (no
 * overlap with the template refresh, which defines layouts) and the template's box is the outer limit.
 * The planner is pure geometry; measuring is the caller's (the same wrap estimate as everywhere, R8).
 * Not wired into binding / figureRegions in the spike (see the ADR draft). Pure logic (R2).
 */

export type ArrangeMode = "side" | "stack" | "fill";
type Box = { x: number; y: number; w: number; h: number };

export interface ArrangeInput {
  /** The single body region (inches). */
  box: Box;
  /** Height (inches) the body text needs at a given width. */
  textHeight: (w: number) => number;
  /** Figure's intrinsic w/h (table: estimated; image: measured). Absent = it stretches to any box. */
  aspect?: number;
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

function fit(box: Box, aspect?: number): Box {
  if (!aspect || box.w <= 0 || box.h <= 0) return box;
  const w = Math.min(box.w, box.h * aspect);
  const h = w / aspect;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

function stack(i: ArrangeInput, gap: number): Arranged {
  const th = Math.min(i.textHeight(i.box.w), i.box.h);
  const text = { x: i.box.x, y: i.box.y, w: i.box.w, h: th };
  const figure = { x: i.box.x, y: i.box.y + th + gap, w: i.box.w, h: Math.max(i.box.h - th - gap, 0) };
  return { mode: "stack", text, figure, drawn: fit(figure, i.aspect), issues: [] };
}

function side(i: ArrangeInput, gap: number, share: number): Arranged {
  const tw = (i.box.w - gap) * share;
  const text = { x: i.box.x, y: i.box.y, w: tw, h: i.box.h };
  const figure = { x: i.box.x + tw + gap, y: i.box.y, w: i.box.w - tw - gap, h: i.box.h };
  const issues = i.textHeight(tw) > i.box.h + 1e-6 ? ["本文が枠の高さに収まりません"] : [];
  return { mode: "side", text, figure, drawn: fit(figure, i.aspect), issues };
}

const area = (b: Box) => b.w * b.h;

export function arrangeBody(i: ArrangeInput, mode: ArrangeMode): Arranged {
  const gap = i.gap ?? 0.2;
  let out: Arranged;
  if (mode === "side") out = side(i, gap, 0.5);
  else if (mode === "stack") out = stack(i, gap);
  else {
    // fill: every candidate whose text fits, best = the largest drawn figure (ties → stack, then the
    // widest text column — text is the main content).
    const cands = [stack(i, gap), ...TEXT_SHARES.map((s) => side(i, gap, s)).reverse()];
    const ok = cands.filter((c) => c.issues.length === 0 && (c.mode !== "stack" || i.textHeight(i.box.w) <= i.box.h));
    const pool = ok.length ? ok : cands;
    out = pool.reduce((best, c) => (area(c.drawn) > area(best.drawn) * 1.05 ? c : best));
    out = { ...out, mode: "fill" };
  }
  const minSide = Math.min(i.box.w, i.box.h) * MIN_FIGURE_SHARE;
  if (Math.min(out.drawn.w, out.drawn.h) < minSide) out.issues.push("図に使える余白が小さすぎます（本文を減らすか、横並びにしてください）");
  if (mode === "stack" && i.textHeight(i.box.w) > i.box.h) out.issues.push("本文が枠の高さに収まりません");
  return out;
}
