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
import { alikeOnBranches, ownRuns, type Segment } from "./edge-label-fans";

export type { Segment } from "./edge-label-fans";

/** What a label should keep clear of. */
export interface LabelObstacles {
  /** `diamond`: only the shape itself is in the way, not the corners around it. */
  nodes: readonly (Box & { diamond?: boolean })[];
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
  /** The box the line leaves: the labels of its branches stand alike. */
  from?: string;
  /** A line that runs back outside the boxes: its label may stand beyond the figure, on the line's outer side. */
  back?: boolean;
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
const COST = { onBox: 10, onBoxShare: 40, acrossLine: 6, acrossFrame: 2, outside: 1.5, extraLine: 0.8, otherSide: 0.3, otherRun: 0.6, offCentre: 2, pastBox: 1, besideOther: 4 };

/** A label beside a diamond stays this far out, 1 being the diamond's own side. */
const DIAMOND_CLEAR = 1.08;

const overlapArea = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** How much of the box a node covers: for a diamond, nothing while the box stays in the corner beside it. */
function overlapNode(b: Box, o: LabelObstacles["nodes"][number]): number {
  if (o.diamond) {
    const off = (lo: number, len: number, mid: number): number => Math.max(0, lo - mid, mid - lo - len);
    if (off(b.x, b.w, o.x + o.w / 2) / (o.w / 2) + off(b.y, b.h, o.y + o.h / 2) / (o.h / 2) >= DIAMOND_CLEAR) return 0;
  }
  return overlapArea(b, o);
}

/** Does the segment pass through the inside of the box? (Liang–Barsky) Asked for every line at every spot tried, so
 *  a line wholly to one side of the box, as nearly all are, is told apart first. */
function crosses([p, q]: Segment, b: Box): boolean {
  const right = b.x + b.w, bottom = b.y + b.h;
  if ((p.x <= b.x && q.x <= b.x) || (p.x >= right && q.x >= right) || (p.y <= b.y && q.y <= b.y) || (p.y >= bottom && q.y >= bottom)) return false;
  const dx = q.x - p.x, dy = q.y - p.y;
  let t0 = 0, t1 = 1;
  if (Math.abs(dx) >= 1e-9) {
    const a = (b.x - p.x) / dx, z = (right - p.x) / dx;
    t0 = Math.max(t0, Math.min(a, z));
    t1 = Math.min(t1, Math.max(a, z));
  } else if (p.x <= b.x || p.x >= right) return false;
  if (Math.abs(dy) >= 1e-9) {
    const a = (b.y - p.y) / dy, z = (bottom - p.y) / dy;
    t0 = Math.max(t0, Math.min(a, z));
    t1 = Math.min(t1, Math.max(a, z));
  } else if (p.y <= b.y || p.y >= bottom) return false;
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

/** The labels of the branches of each box, all in the same place on their branches: over the whole figure, or at least
 *  for each box. What has no such place is left out. */
function placeBranches(requests: readonly LabelRequest[], lines: readonly Segment[], clear: (box: Box) => boolean): Map<LabelRequest, PlacedLabel> {
  const byBox = new Map<string, LabelRequest[]>();
  for (const r of requests) if (r.from !== undefined) byBox.set(r.from, [...(byBox.get(r.from) ?? []), r]);
  const fans = [...byBox.values()].filter((f) => f.length > 1);
  const out = new Map<LabelRequest, PlacedLabel>();
  const tryAlike = (some: LabelRequest[][]): boolean => {
    for (let n = 0; n < MAX_LINES; n++) {
      const shaped = some.map((fan) => fan.map((r) => {
        const shapes = shapesOf(r.text, r.fontSize);
        return { ...shapes[Math.min(n, shapes.length - 1)], runs: ownRuns(r.points, lines), gap: (r.fontSize / 72) * 0.4 };
      }));
      const earlier = [...out.values()].map((l) => l.box);
      const boxes = alikeOnBranches(shaped, (box, placed) => clear(box) && [...earlier, ...placed].every((o) => overlapArea(box, o) < 1e-6));
      if (!boxes) continue;
      some.forEach((fan, i) => fan.forEach((r, k) => out.set(r, { box: boxes[i][k], lines: shaped[i][k].lines, covers: 0 })));
      return true;
    }
    return false;
  };
  if (fans.length > 0 && !tryAlike(fans)) for (const fan of fans) tryAlike([fan]);
  return out;
}

/** Place every label in order; a placed label is an obstacle for the ones after it.
 *  @param scale how much larger than `fontSize` the labels may become: the distance to other lines is kept for that size. */
export function placeEdgeLabels(requests: readonly LabelRequest[], around: LabelObstacles, scale = 1): PlacedLabel[] {
  const taken: Box[] = [...around.marks];
  const frameLines = around.frames.flatMap(outline);
  const xs = [...[...around.nodes, ...around.frames].flatMap((b) => [b.x, b.x + b.w]), ...around.lines.flat().map((p) => p.x)];
  const ys = [...[...around.nodes, ...around.frames].flatMap((b) => [b.y, b.y + b.h]), ...around.lines.flat().map((p) => p.y)];
  const extent = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };

  /** Stops counting at `enough`: the spot has lost by then. */
  const costOf = (box: Box, mayLeave = false, enough = Infinity): number => {
    let cost = 0;
    for (const o of [...around.nodes, ...taken]) {
      const share = overlapNode(box, o) / (box.w * box.h);
      if (share > 1e-6) cost += COST.onBox + COST.onBoxShare * share;
    }
    if (cost >= enough) return cost;
    for (const l of around.lines) if (crosses(l, box)) cost += COST.acrossLine;
    for (const l of frameLines) if (crosses(l, box)) cost += COST.acrossFrame;
    if (!mayLeave && (box.x < extent.x0 || box.x + box.w > extent.x1 || box.y < extent.y0 || box.y + box.h > extent.y1)) cost += COST.outside;
    return cost;
  };

  const branches = placeBranches(requests, around.lines, (box) => costOf(box) === 0);
  taken.push(...[...branches.values()].map((l) => l.box));

  return requests.map((request) => {
    const { text, points, fontSize, back } = request;
    const alike = branches.get(request);
    if (alike) return alike;
    const shapes = shapesOf(text, fontSize);
    const gap = (fontSize / 72) * 0.4;
    let best: { box: Box; lines: string[]; cost: number } | undefined;
    // As near to a line of another pair of boxes as to its own, a label reads as the other one's.
    const own = new Set(points.map((p) => `${p.x},${p.y}`));
    const others = around.lines.filter(([a, b]) => !own.has(`${a.x},${a.y}`) && !own.has(`${b.x},${b.y}`));
    const apart = 4 * gap * scale;
    const beside = (b: Box): number =>
      (others.some((l) => crosses(l, { x: b.x - apart, y: b.y - apart, w: b.w + 2 * apart, h: b.h + 2 * apart })) ? COST.besideOther : 0);
    const consider = (box: Box, lines: string[], base: number): void => {
      if (best && base >= best.cost - 1e-9) return;
      const covered = base + costOf(box, back, best ? best.cost - base : Infinity);
      const cost = best && covered >= best.cost ? covered : covered + beside(box);
      if (!best || cost < best.cost - 1e-9) best = { box, lines, cost };
    };

    const runs = ownRuns(points, around.lines).sort((a, b) => b.len - a.len);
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
            const hit = around.nodes.filter((o) => overlapNode(box, o) > 1e-6);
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
      ? { box: best.box, lines: best.lines, covers: costOf(best.box, back) + beside(best.box) }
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
    return placeEdgeLabels(sized, around, Math.max(1, scale) / k).map((l, i) => ({ ...l, fontSize: sized[i].fontSize }));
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
