/**
 * edge-label-place.ts — #875: where the label of a connector goes, and how large its box is.
 *
 * A label sits BESIDE its line (above a horizontal run, right of a vertical one). In a tight gap that spot can reach
 * onto a node box, another line, a group's name or another label, so the spots around the line — both sides, along
 * each run, past the boxes, broken into two or three lines — are compared and the least obstructed one wins; near
 * ties go to the plain spot. The box is measured from the text (full-width / half-width characters at the drawn
 * size), and the painter draws the lines as given (TextOpts.tight), so preview and PPTX cannot wrap differently.
 *
 * Pure (R2).
 */
import type { ConnectionPoint } from "./layout-engine";
import { estTextWidth, wrapToWidth, type Box } from "./draw-target";

export type Segment = readonly [ConnectionPoint, ConnectionPoint];

/** What a label should keep clear of. */
export interface LabelObstacles {
  nodes: readonly Box[];
  /** Every connector drawn, the label's own included. */
  lines: readonly Segment[];
  /** Lane headers and the gaps between lanes, the names of groups, and the UML / crow's-foot decorations at line ends. */
  marks: readonly Box[];
  /** Group outlines: crossing one is untidy, not unreadable. */
  frames: readonly Box[];
}

export interface LabelRequest {
  text: string;
  points: readonly ConnectionPoint[];
  /** Font size in points, in the same (untransformed) coordinates as `points`. */
  fontSize: number;
}

export interface PlacedLabel {
  box: Box;
  lines: string[];
  /** What it still covers, in COST units (0 = nothing). */
  covers: number;
}

const LINE_PITCH = 1.2;
const MAX_LINES = 3;
/** Shorter pieces than this many full-width characters are not worth a line break. */
const MIN_PIECE_EM = 3;
/** A label wider than this is broken even when there is room (inches). */
const MAX_WIDTH = 2.4;

// Costs, in "how much worse than the plain spot" units.
const COST = { onBox: 10, onBoxShare: 40, acrossLine: 6, acrossFrame: 2, outside: 1.5, extraLine: 0.8, otherSide: 0.3, otherRun: 0.6, offCentre: 2, pastBox: 1 };

const overlapArea = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** Does the segment pass through the inside of the box? (Liang–Barsky) */
function crosses([p, q]: Segment, b: Box): boolean {
  let t0 = 0, t1 = 1;
  for (const [from, d, lo, hi] of [[p.x, q.x - p.x, b.x, b.x + b.w], [p.y, q.y - p.y, b.y, b.y + b.h]]) {
    if (Math.abs(d) < 1e-9) {
      if (from <= lo || from >= hi) return false;
      continue;
    }
    const a = (lo - from) / d, z = (hi - from) / d;
    t0 = Math.max(t0, Math.min(a, z));
    t1 = Math.min(t1, Math.max(a, z));
  }
  return t1 - t0 > 1e-6;
}

const outline = (b: Box): Segment[] => {
  const [tl, tr, br, bl] = [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }];
  return [[tl, tr], [tr, br], [br, bl], [bl, tl]];
};

const sized = (lines: string[], fontSize: number): { lines: string[]; w: number; h: number } => ({
  lines,
  w: (Math.max(...lines.map((l) => estTextWidth(l, fontSize))) + fontSize * 0.4) / 72,
  h: (lines.length * fontSize * LINE_PITCH) / 72,
});

/** The label on one line, and evenly broken into 2–3 lines where no word has to be cut. */
function shapesOf(text: string, fontSize: number): { lines: string[]; w: number; h: number }[] {
  const one = sized([text], fontSize);
  const full = estTextWidth(text, fontSize);
  const broken: { lines: string[]; w: number; h: number }[] = [];
  for (let n = 2; n <= MAX_LINES; n++) {
    if (full / n < MIN_PIECE_EM * fontSize) break;
    const lines = wrapToWidth(text, full / n + fontSize, fontSize, {});
    const cutsWord = lines.join("").replace(/\s/g, "") !== text.replace(/\s/g, "") || text.split(/\s+/).some((w) => /^[\x21-\x7e]+$/.test(w) && !lines.some((l) => l.includes(w)));
    if (lines.length > 1 && lines.length <= MAX_LINES && !cutsWord) broken.push(sized(lines, fontSize));
  }
  const fitting = broken.filter((s) => s.w <= MAX_WIDTH);
  if (one.w <= MAX_WIDTH) return [one, ...broken];
  return fitting.length > 0 ? fitting : [one, ...broken];
}

/** Place every label in order; a placed label is an obstacle for the ones after it. */
export function placeEdgeLabels(requests: readonly LabelRequest[], around: LabelObstacles): PlacedLabel[] {
  const taken: Box[] = [...around.marks];
  const frameLines = around.frames.flatMap(outline);
  const xs = [...[...around.nodes, ...around.frames].flatMap((b) => [b.x, b.x + b.w]), ...around.lines.flat().map((p) => p.x)];
  const ys = [...[...around.nodes, ...around.frames].flatMap((b) => [b.y, b.y + b.h]), ...around.lines.flat().map((p) => p.y)];
  const extent = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };

  const costOf = (box: Box): number => {
    let cost = 0;
    for (const o of [...around.nodes, ...taken]) {
      const share = overlapArea(box, o) / (box.w * box.h);
      if (share > 1e-6) cost += COST.onBox + COST.onBoxShare * share;
    }
    for (const l of around.lines) if (crosses(l, box)) cost += COST.acrossLine;
    for (const l of frameLines) if (crosses(l, box)) cost += COST.acrossFrame;
    if (box.x < extent.x0 || box.x + box.w > extent.x1 || box.y < extent.y0 || box.y + box.h > extent.y1) cost += COST.outside;
    return cost;
  };

  return requests.map(({ text, points, fontSize }) => {
    const shapes = shapesOf(text, fontSize);
    const gap = (fontSize / 72) * 0.4;
    let best: { box: Box; lines: string[]; cost: number } | undefined;
    const consider = (box: Box, lines: string[], base: number): void => {
      if (best && base >= best.cost - 1e-9) return;
      const cost = base + costOf(box);
      if (!best || cost < best.cost - 1e-9) best = { box, lines, cost };
    };

    const runs = points.slice(1)
      .map((q, i) => ({ p: points[i], q, len: Math.hypot(q.x - points[i].x, q.y - points[i].y) }))
      .filter((r) => r.len > 1e-6)
      .sort((a, b) => b.len - a.len);
    for (const [ri, { p, q, len }] of runs.entries()) {
      // The unit normal that points up, or right for a vertical run.
      let n = { x: (q.y - p.y) / len, y: -(q.x - p.x) / len };
      if (n.y > 1e-6 || (Math.abs(n.y) <= 1e-6 && n.x < 0)) n = { x: -n.x, y: -n.y };
      for (const [si, shape] of shapes.entries()) {
        const { w, h, lines } = shape;
        const reach = (Math.abs(n.x) * w + Math.abs(n.y) * h) / 2 + gap;
        for (const side of [1, -1]) {
          for (const at of [0.5, 0.35, 0.65, 0.2, 0.8]) {
            const base = (ri > 0 ? COST.otherRun : 0) + si * COST.extraLine + (side < 0 ? COST.otherSide : 0) + Math.abs(at - 0.5) * COST.offCentre;
            const cx = p.x + (q.x - p.x) * at + n.x * side * reach;
            const cy = p.y + (q.y - p.y) * at + n.y * side * reach;
            const box = { x: cx - w / 2, y: cy - h / 2, w, h };
            consider(box, lines, base);
            // Wider than the gap between two boxes: move on past them, still centred on the line.
            const hit = around.nodes.filter((o) => overlapArea(box, o) > 1e-6);
            if (hit.length === 0) continue;
            const past = Math.abs(n.y) >= Math.abs(n.x)
              ? { ...box, y: n.y * side < 0 ? Math.min(...hit.map((o) => o.y)) - gap - h : Math.max(...hit.map((o) => o.y + o.h)) + gap }
              : { ...box, x: n.x * side < 0 ? Math.min(...hit.map((o) => o.x)) - gap - w : Math.max(...hit.map((o) => o.x + o.w)) + gap };
            consider(past, lines, base + COST.pastBox + Math.hypot(past.x - box.x, past.y - box.y));
          }
        }
      }
    }
    const placed: PlacedLabel = best
      ? { box: best.box, lines: best.lines, covers: costOf(best.box) }
      : { box: { x: points[0]?.x ?? 0, y: points[0]?.y ?? 0, w: shapes[0].w, h: shapes[0].h }, lines: shapes[0].lines, covers: 0 };
    taken.push(placed.box);
    return placed;
  });
}

/** The labels as large as `scale` times their size where that covers nothing more than at their own size does; a figure
 *  has one size for all of them. */
export function placeEdgeLabelsLarge(requests: readonly LabelRequest[], around: LabelObstacles, scale: number): (PlacedLabel & { fontSize: number })[] {
  const at = (k: number) => {
    const sized = requests.map((r) => ({ ...r, fontSize: r.fontSize * k }));
    return placeEdgeLabels(sized, around).map((l, i) => ({ ...l, fontSize: sized[i].fontSize }));
  };
  const covers = (ls: readonly PlacedLabel[]) => ls.reduce((sum, l) => sum + l.covers, 0);
  const own = at(1);
  if (requests.length === 0) return own;
  for (let k = scale; k > 1.03; k /= 1.08) {
    const larger = at(k);
    if (covers(larger) <= covers(own) + 0.01) return larger;
  }
  return own;
}
