/**
 * layout-block-figure-align.ts — how the box-and-line figures of a ```layout block line up with what stands beside them.
 *
 *  - Figures side by side in equal boxes ("before" and "after") have boxes and text of one size: that of the figure with
 *    the least room. A column of steps then starts at the same height, a row at the same left edge.
 *  - A row of steps right above as many columns of text has each step above its column.
 *  - A bar chart over or under columns of text, one per bar, has each bar at its column (layout-block-under-chart),
 *    and one beside columns of text has each bar at its text (layout-block-beside-chart).
 *
 * All only choose the figure's box and arrangement (FigureBox), which every reader of the figure follows (R8); a figure
 * whose arrangement the author wrote, and one with lanes or groups, stays as it is. Pure (R2).
 */
import type { DiagramSpec } from "./schema";
import { arrangedSpec, FIT_PAD, fitTransform, type Box, type FigureBox } from "./draw-target";
import { SECOND_ENGINE_TYPES } from "./diagram-painter";
import { isFree } from "./figure-arrange";
import { diagramExtent } from "./figure-draw-region";
import { drawnNamePt } from "./diagram-node-shrink";
import { assignLayers } from "./layout-engine";
import { chartAtColumns } from "./layout-block-under-chart";
import { chartBesideTexts } from "./layout-block-beside-chart";
import type { Laid } from "./layout-block-flex";

export interface PlacedFigure { laid: Laid; parents: readonly Laid[]; spec: DiagramSpec; region: FigureBox }

const SAME = 0.02; // inches: boxes that differ by less count as equal
const STEP_SHARE = 0.82; // of a column's pitch: the rest is the arrow
const STEP_RATIO = 2.8; // width : height of a step, at most

/** Steps for a column with room beside it. */
const WIDE_STEPS = { node_width: 3.2, node_height: 0.9, v_gap: 0.55 };

const isPlain = (s: DiagramSpec): boolean =>
  !SECOND_ENGINE_TYPES.has(s.type) && s.lanes.length === 0 && s.groups.length === 0 && s.nodes.length > 1 && isFree(s);
const near = (a: number, b: number): boolean => Math.abs(a - b) < SAME;

/** The figures' boxes, with those that have a counterpart fitted to it. */
export function alignFigures(figures: readonly PlacedFigure[]): FigureBox[] {
  const out = figures.map((f) => (isPlain(f.spec) ? aboveColumns(f) : chartAtColumns(f.laid, f.parents, f.spec, f.region.textPt) ?? chartBesideTexts(f.laid, f.parents, f.spec, f.region.textPt)) ?? f.region);
  const done = new Set<number>();
  figures.forEach((f, i) => {
    if (done.has(i) || !isPlain(f.spec) || out[i] !== f.region) return;
    const row = figures.flatMap((g, j) => (isPlain(g.spec) && out[j] === g.region && g.spec.direction === f.spec.direction
      && near(g.laid.y, f.laid.y) && near(g.laid.h, f.laid.h) && near(g.laid.w, f.laid.w) ? [j] : []));
    row.forEach((j) => done.add(j));
    if (row.length > 1) oneSize(row.map((j) => figures[j])).forEach((r, k) => { out[row[k]] = r; });
  });
  return out;
}

interface Drawn { spec: DiagramSpec; scale: number; w: number; h: number; left: number; top: number }

function drawn(spec: DiagramSpec, region: FigureBox): Drawn {
  const s = arrangedSpec(spec, region);
  const e = diagramExtent(s)!;
  const t = fitTransform(e, region);
  return { spec: s, scale: t.scale, w: (e.maxX - e.minX) * t.scale, h: (e.maxY - e.minY) * t.scale, left: e.minX * t.scale + t.offsetX, top: e.minY * t.scale + t.offsetY };
}

function oneSize(row: readonly PlacedFigure[]): FigureBox[] {
  const all = row.map((f) => drawn(f.spec, f.region));
  const size = (d: Drawn): number => d.scale * d.spec.layout.node_width;
  const least = all.reduce((a, b) => (size(b) < size(a) ? b : a));
  const { laid: at, spec: written } = row[all.indexOf(least)];
  // a short column of steps in a wide box: wider, higher steps hold larger names
  const wider = drawn(written, { x: at.x, y: at.y, w: at.w, h: at.h, arranged: { direction: written.direction, layout: { ...written.layout, ...WIDE_STEPS } } });
  const model = (written.direction === "TB" || written.direction === "BT") && size(wider) > size(least) && wider.scale * WIDE_STEPS.v_gap > 0.18 ? wider : least;
  const down = model.spec.direction === "TB" || model.spec.direction === "BT";
  const arranged = { direction: model.spec.direction, layout: model.spec.layout };
  const boxes = row.map(({ spec, laid }): FigureBox => {
    const e = diagramExtent(arrangedSpec(spec, { arranged }))!;
    const w = (e.maxX - e.minX) * model.scale, h = (e.maxY - e.minY) * model.scale;
    const x = down ? laid.x + (laid.w - w) / 2 : laid.x + model.left - at.x;
    const y = down ? laid.y + model.top - at.y : laid.y + (laid.h - h) / 2;
    return { x: x - FIT_PAD, y: y - FIT_PAD, w: w + 2 * FIT_PAD, h: h + 2 * FIT_PAD, arranged };
  });
  const inside = boxes.every((b, i) => within(b, row[i].laid));
  if (!inside) return row.map((f) => f.region);
  const pt = Math.min(...row.map(({ spec }, i) => drawnNamePt(spec, boxes[i]) ?? Infinity));
  return boxes.map((b) => ({ ...b, textPt: pt }));
}

const within = (b: Box, slot: Box): boolean =>
  b.x >= slot.x - FIT_PAD - SAME && b.y >= slot.y - FIT_PAD - SAME && b.x + b.w <= slot.x + slot.w + FIT_PAD + SAME && b.y + b.h <= slot.y + slot.h + FIT_PAD + SAME;

/** The box of a row of steps whose next neighbour below is a row of as many equal columns. */
function aboveColumns({ laid, parents, spec }: PlacedFigure): FigureBox | undefined {
  const parent = parents[parents.length - 1];
  const next = parent?.kids[parent.kids.indexOf(laid) + 1];
  const cols = next?.kids ?? [];
  const n = spec.nodes.length;
  if (spec.direction !== "LR" || cols.length !== n || !next || next.y < laid.y + laid.h - SAME) return undefined;
  if (new Set(assignLayers(spec).values()).size !== n || spec.nodes.some((s) => s.shape === "start" || s.shape === "end")) return undefined;
  const pitch = (cols[n - 1].x - cols[0].x) / (n - 1);
  if (!(pitch > 0) || !cols.every((c, i) => near(c.y, cols[0].y) && near(c.w, cols[0].w) && near(c.x, cols[0].x + i * pitch))) return undefined;
  const w = Math.min(cols[0].w, pitch * STEP_SHARE);
  const h = Math.min(laid.h - 2 * FIT_PAD, w / STEP_RATIO);
  if (!(h > 0)) return undefined;
  const styles = [cols[0].node, next.node, parent.node].map((k) => ("style" in k ? k.style : undefined));
  const centred = styles.find((s) => s?.textAlign)?.textAlign === "center";
  const arranged = { direction: spec.direction, layout: { ...spec.layout, node_width: w, node_height: h, v_gap: pitch - w } };
  const e = diagramExtent(arrangedSpec(spec, { arranged }))!;
  const x = cols[0].x + (centred ? (cols[0].w - w) / 2 : 0);
  const high = e.maxY - e.minY, wide = pitch * (n - 1) + w; // a diamond is taller than the other steps
  if (high > laid.h + SAME) return undefined;
  return { x: x - FIT_PAD, y: laid.y + (laid.h - high) / 2 - FIT_PAD, w: wide + 2 * FIT_PAD, h: high + 2 * FIT_PAD, arranged };
}
