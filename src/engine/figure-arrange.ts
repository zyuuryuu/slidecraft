/**
 * figure-arrange.ts — another arrangement for a box-and-line figure whose text would be too small where it is drawn
 * (#1097).
 *
 * A figure is laid out for the slide's proportions and then shrunk into its box: seven steps from left to right in a
 * half-slide column end at 6pt, although the same steps from top to bottom would hold 14pt. When the figure as written
 * has text below READABLE_PT, names below GOOD_NAME_PT or runs off the slide, this module tries other box shapes, gaps and the other flow direction, paints each of
 * them with the ONE painter into a recording target, and keeps the one whose smallest text is largest (R8: no second
 * estimate of a text size).
 *
 *  - The written direction is kept as long as one of its arrangements reads well.
 *  - Boxes keep a distance, and lines and labels stay on the slide.
 *  - What the author placed stays: a `layout`, a moved node or a moved line end switches this off.
 *  - The layout engine is not touched: an arrangement is only another `direction` and `layout` for it (R5).
 *
 * The result travels with the figure's box (FigureBox.arranged), so that the export, the preview, the marks and the
 * diagnostics draw and read the same figure. Pure (R2).
 */
import { LayoutConfigSchema, type DiagramSpec } from "./schema";
import { arrangedSpec, type Arrangement, type Box, type FigureBox } from "./draw-target";
import { diagramNodeBoxes, SECOND_ENGINE_TYPES } from "./diagram-painter";
import { paintedExtent } from "./figure-painted-extent";
import { PACKED_GAP } from "./lane-pack";
import { SLIDE_H, SLIDE_W } from "./layout-engine";

/** A figure whose smallest text is at least this large (pt) stays as written. */
export const READABLE_PT = 10;
/** Less gain than this is not worth a figure that looks different from what was written. */
const MIN_GAIN = 1.1;
/** Names below this size (pt) are enlarged by wider boxes and smaller gaps also in a readable figure that runs down the
 *  slide; one that runs across it has no width to spare, and reads better below the text (body-auto-stack). The written direction
 *  is given up only when the figure is not readable, its names stay below this size and the other one reads better. */
export const GOOD_NAME_PT = 14;
/** The least distance between two boxes (inches): room for an arrow that is seen as one. */
const MIN_GAP_IN = 0.18;

/** The distance (inches) a line with a label on it needs between its boxes, so that the label is clear of both. */
const LABEL_ROOM_IN = 0.32;
/** The same for a line with a bend: the label stands beside the half after it. */
const BENT_LABEL_ROOM_IN = 0.56;
/** The same for a line without a label, straight and bent: the arrow after the bend must be seen as one. */
const ARROW_ROOM_IN = 0.25;
const BENT_ARROW_ROOM_IN = 0.42;
/** Two boxes this much out of line (inches) are joined by a line with a bend. */
const ALIGNED_IN = 0.02;
/** What no room at all for a line costs a readable arrangement (pt of text), and half the room half of it; an unreadable
 *  arrangement needs its size more. */
const TIGHT_LABEL_PT = 36;
/** What each pt costs that the names stay below GOOD_NAME_PT: more than the room for a label gains. */
const SMALL_NAME = 8;
/** A readable arrangement comes before every other one. */
const READABLE_FIRST = 100;

const FLIPPED = { LR: "TB", TB: "LR", RL: "BT", BT: "RL" } as const;
const WIDTHS = [2, 3, 4];
const HEIGHTS = [0.5, 0.7, 0.78, 0.85, 1, 1.4];
const GAPS = [0.4, 0.55, 0.72, 0.8, 1.2, 1.8];
/** Boxes flatter than this look like bars, squarer ones like tiles. */
const RATIO = { min: 1.4, max: 6 };

export const runsDown = (spec: DiagramSpec): boolean => spec.direction === "TB" || spec.direction === "BT";

const LAYOUTS = WIDTHS.flatMap((node_width) => HEIGHTS.filter((h) => node_width / h >= RATIO.min && node_width / h <= RATIO.max)
  .flatMap((node_height) => GAPS.map((v_gap) => ({ node_width, node_height, h_gap: 0.4, v_gap }))));

/** A figure with more boxes than this costs too much time to try them all, and only a few can make a difference. */
const MANY_NODES = 16;
const FEW_LAYOUTS = LAYOUTS.filter((l) => l.node_width < 4 && (l.node_height === 0.7 || l.node_height === 1) && (l.v_gap === 0.55 || l.v_gap === 1.2));

/** Did the author leave the arrangement to the app? */
export function isFree(spec: DiagramSpec): boolean {
  const auto = LayoutConfigSchema.parse({});
  return (Object.keys(auto) as (keyof typeof auto)[]).every((k) => spec.layout[k] === auto[k])
    && !spec.nodes.some((n) => n.override)
    && !spec.edges.some((e) => e.style?.srcPort || e.style?.tgtPort);
}

/** The smallest text counts most, then the smallest name. */
const scoreOf = (d: { min: number; name: number }): number => d.min + d.name / 2;

interface Drawn { min: number; name: number; inside: boolean; gap: number; lineRoom: number }

/** What `spec` looks like in `region`: its smallest text and smallest name of a box (pt), whether everything stays on the slide, and the
 *  distance (inches) between the two boxes that are closest, and the share of the room it needs that the tightest
 *  line has. */
function drawn(spec: DiagramSpec, region: FigureBox | undefined): Drawn {
  const options = { omitTitle: true, useHeaderBar: false, region };
  const e = paintedExtent(spec, options);
  const byId = diagramNodeBoxes(spec, options);
  const boxes = [...(byId?.values() ?? [])];
  const between = (a: Box, b: Box) => Math.max(a.x - b.x - b.w, b.x - a.x - a.w, a.y - b.y - b.h, b.y - a.y - a.h);
  const holds = (a: Box, b: Box) => a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h; // a group and what is in it
  const gaps = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => !holds(a, b) && !holds(b, a)).map((b) => between(a, b)));
  const rooms = spec.edges.filter((l) => l.from !== l.to).flatMap((l) => {
    const [a, b] = [byId?.get(l.from), byId?.get(l.to)];
    if (!a || !b) return [];
    const bent = Math.abs(a.x + a.w / 2 - b.x - b.w / 2) > ALIGNED_IN && Math.abs(a.y + a.h / 2 - b.y - b.h / 2) > ALIGNED_IN;
    return [between(a, b) / (l.label ? (bent ? BENT_LABEL_ROOM_IN : LABEL_ROOM_IN) : bent ? BENT_ARROW_ROOM_IN : ARROW_ROOM_IN)];
  });
  return {
    min: e?.minFontPt ?? 0, name: e?.minNamePt ?? 0, gap: Math.min(...gaps), lineRoom: Math.min(1, ...rooms),
    inside: !!e && e.minX >= 0 && e.minY >= 0 && e.maxX <= SLIDE_W && e.maxY <= SLIDE_H,
  };
}

/**
 * The arrangement that makes `spec` readable, or undefined to draw it as written.
 * @param place the box a given arrangement of the figure is drawn in; undefined = not at all.
 * @param written where the figure as written is drawn (undefined = the full slide, as laid out).
 * @param by what `place` depends on besides the figure: equal values = an equal answer.
 */
export function readableArrangement(spec: DiagramSpec, written: FigureBox | undefined, place: (spec: DiagramSpec) => FigureBox | undefined, by: unknown): Arrangement | undefined {
  if (SECOND_ENGINE_TYPES.has(spec.type) || spec.nodes.length < 2 || !isFree(spec)) return undefined;
  const key = JSON.stringify([spec, written, by]);
  const known = seen.get(key);
  if (known) return known.at;
  const at = search(spec, written, place);
  if (seen.size >= KEPT) seen.delete(seen.keys().next().value!);
  seen.set(key, { at });
  return at;
}

/** The preview, the marks, the diagnostics and the export ask for the same figure again and again. */
const seen = new Map<string, { at?: Arrangement }>();
const KEPT = 200;

function search(spec: DiagramSpec, written: FigureBox | undefined, place: (spec: DiagramSpec) => FigureBox | undefined): Arrangement | undefined {
  const now = drawn(spec, written);
  const readable = now.min >= READABLE_PT && now.inside; // then the author's direction stays
  // Lanes as written share out a whole slide: in a smaller place, closing them up pays off sooner (lane-pack).
  const lanes = spec.lanes.length > 0;
  if (readable && (lanes ? !written || now.min >= GOOD_NAME_PT : now.name >= GOOD_NAME_PT || !runsDown(spec))) return undefined;
  const room = Math.min(MIN_GAP_IN, now.gap * 0.9); // boxes in groups stand closer than that as written
  const best = (direction: DiagramSpec["direction"]) => (spec.nodes.length > MANY_NODES ? FEW_LAYOUTS : LAYOUTS).reduce<{ at?: Arrangement; min: number; name: number; score: number }>((top, layout) => {
    const at = { direction, layout: spec.lanes.length ? { ...layout, h_gap: PACKED_GAP } : layout };
    const s = arrangedSpec(spec, { arranged: at });
    const region = place(s);
    if (!region) return top;
    const { min, name, inside, gap, lineRoom: free } = drawn(s, region);
    const score = scoreOf({ min, name }) + (min < READABLE_PT ? 0 : READABLE_FIRST - TIGHT_LABEL_PT * (1 - Math.min(1, Math.max(0, free))) - SMALL_NAME * Math.max(0, GOOD_NAME_PT - name));
    return inside && gap >= room && score > top.score + 0.01 ? { at, min, name, score } : top;
  }, { min: 0, name: 0, score: 0 });
  const same = best(spec.direction);
  const other = readable || (same.min >= READABLE_PT && same.name >= GOOD_NAME_PT) ? same : best(FLIPPED[spec.direction]);
  const chosen = other.score > same.score ? other : same;
  const larger = readable && !lanes ? chosen.name >= now.name * MIN_GAIN : scoreOf(chosen) >= scoreOf(now) * MIN_GAIN; // readable: the names are what is small
  const enough = now.inside ? larger && chosen.min >= now.min * 0.95 : chosen.min >= Math.min(now.min, READABLE_PT);
  return enough ? chosen.at : undefined;
}

/** A gantt chart whose names would be too small to read in `box`, one row a task: as a plan with the names inside the bars,
 *  where tasks that do not overlap share a row (diagram-roadmap), when that is larger. A style the author wrote stays. */
export function planArrangement(spec: DiagramSpec, box: FigureBox): Arrangement | undefined {
  if (spec.type !== "gantt" || !spec.gantt || spec.gantt.style) return undefined;
  const key = JSON.stringify([spec, box.w, box.h]);
  const known = seen.get(key);
  if (known) return known.at;
  const smallest = (s: DiagramSpec) => paintedExtent(s, { omitTitle: true, useHeaderBar: false, region: box })?.minFontPt ?? 0;
  const now = smallest(spec), gantt = { ...spec.gantt, style: "roadmap" as const };
  const at = now < READABLE_PT && smallest({ ...spec, gantt }) >= now * MIN_GAIN ? { direction: spec.direction, layout: spec.layout, gantt } : undefined;
  if (seen.size >= KEPT) seen.delete(seen.keys().next().value!);
  seen.set(key, { at });
  return at;
}
