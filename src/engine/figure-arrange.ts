/**
 * figure-arrange.ts — another arrangement for a box-and-line figure whose text would be too small where it is drawn
 * (#1097).
 *
 * A figure is laid out for the slide's proportions and then shrunk into its box: seven steps from left to right in a
 * half-slide column end at 6pt, although the same steps from top to bottom would hold 14pt. When the figure as written
 * has text below READABLE_PT or runs off the slide, this module tries other box shapes, gaps and the other flow direction, paints each of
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
/** The written direction is given up when its names stay below this size (pt) and the other one reads better. */
const GOOD_NAME_PT = 14;
/** The least distance between two boxes (inches): room for an arrow that is seen as one. */
const MIN_GAP_IN = 0.18;

const FLIPPED = { LR: "TB", TB: "LR", RL: "BT", BT: "RL" } as const;
const WIDTHS = [2, 3, 4];
const HEIGHTS = [0.5, 0.7, 1, 1.4];
const GAPS = [0.4, 0.55, 0.8, 1.2, 1.8];
/** Boxes flatter than this look like bars, squarer ones like tiles. */
const RATIO = { min: 1.4, max: 6 };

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

/** The smallest text counts most, then the size of the names. */
const scoreOf = (d: { min: number; max: number }): number => d.min + d.max / 2;

interface Drawn { min: number; max: number; inside: boolean; gap: number }

/** What `spec` looks like in `region`: its smallest and largest text (pt), whether everything stays on the slide, and the
 *  distance (inches) between the two boxes that are closest. */
function drawn(spec: DiagramSpec, region: FigureBox | undefined): Drawn {
  const options = { omitTitle: true, useHeaderBar: false, region };
  const e = paintedExtent(spec, options);
  const boxes = [...(diagramNodeBoxes(spec, options)?.values() ?? [])];
  const holds = (a: Box, b: Box) => a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h; // a group and what is in it
  const gaps = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => !holds(a, b) && !holds(b, a)).map((b) =>
    Math.max(a.x - b.x - b.w, b.x - a.x - a.w, a.y - b.y - b.h, b.y - a.y - a.h)));
  return {
    min: e?.minFontPt ?? 0, max: e?.maxFontPt ?? 0, gap: Math.min(...gaps),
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
  // Lanes as written share out a whole slide: in a smaller place, closing them up pays off sooner (lane-pack).
  const enoughPt = spec.lanes.length && written ? GOOD_NAME_PT : READABLE_PT;
  if (now.min >= enoughPt && now.inside) return undefined;
  const room = Math.min(MIN_GAP_IN, now.gap * 0.9); // boxes in groups stand closer than that as written
  const best = (direction: DiagramSpec["direction"]) => (spec.nodes.length > MANY_NODES ? FEW_LAYOUTS : LAYOUTS).reduce<{ at?: Arrangement; min: number; max: number; score: number }>((top, layout) => {
    const at = { direction, layout: spec.lanes.length ? { ...layout, h_gap: PACKED_GAP } : layout };
    const s = arrangedSpec(spec, { arranged: at });
    const region = place(s);
    if (!region) return top;
    const { min, max, inside, gap } = drawn(s, region);
    const score = scoreOf({ min, max });
    return inside && gap >= room && score > top.score + 0.01 ? { at, min, max, score } : top;
  }, { min: 0, max: 0, score: 0 });
  const same = best(spec.direction);
  const readable = now.min >= READABLE_PT && now.inside; // then the author's direction stays
  const other = readable || (same.min >= READABLE_PT && same.max >= GOOD_NAME_PT) ? same : best(FLIPPED[spec.direction]);
  const chosen = other.score > same.score ? other : same;
  const enough = now.inside ? chosen.score >= scoreOf(now) * MIN_GAIN && chosen.min >= now.min * 0.95 : chosen.min >= Math.min(now.min, READABLE_PT);
  return enough ? chosen.at : undefined;
}
