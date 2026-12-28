/**
 * diagram-quadrant-bubbles.ts — the 2x2 figure whose points have a `size`: as wide as its frame, a circle per point whose
 * area is the size, a short name inside the circle and a longer one beside it (point-labels), each quadrant's name in the
 * corner that is free of circles. Pure (R2).
 */
import { chartLayoutSize, estTextWidth, wrapToWidth, type Box, type DrawTarget } from "./draw-target";
import { readableLines } from "./figure-label-break";
import { TEXT_SCALE, textRoom } from "./figure-text";
import { SLIDE_H, SLIDE_W } from "./layout-engine";
import { LABEL_ALIGN, overlapArea, placePointLabels, type LabelSide } from "./point-labels";
import { AREAS, quadrantPaint, type AreaKey } from "./quadrant-data";
import { bubbleRadius, sizeNote } from "./scatter-data";
import type { DiagramSpec } from "./schema";
import { bareTextColor, type ThemeConfig } from "./theme";

const POINT_PT = 9;
const AREA_PT = 11;
const AXIS_PT = 10;
const LINE = 1.4 / 72; // inches per pt of a line
const EDGE = 0.1;
const MIN_PLOT = { w: 2.6, h: 1.8 };
const Y_NAME_W = 0.62; // the names of the y axis are broken into lines about this long
const LINE_ROOM = 0.06; // a name keeps half of this from a centre line
const SPARE = 1.08; // typefaces set a text wider than estimated
const widthOf = (t: string, pt: number) => (estTextWidth(t, pt) / 72) * SPARE;

export interface QuadrantBubbles {
  plot: Box;
  areas: { key: AreaKey; cell: Box; lines: string[]; text: Box; align: "left" | "right" }[];
  /** `box`: the name, inside the circle or beside it. */
  points: { x: number; y: number; r: number; label: string; inside: boolean; side: LabelSide; box: Box }[];
  /** The names at the ends of the axes, and what the size means. */
  words: { lines: string[]; box: Box; align: "left" | "center" | "right" }[];
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const boxOf = (p: { x: number; y: number; r: number }): Box => ({ x: p.x - p.r, y: p.y - p.r, w: 2 * p.r, h: 2 * p.r });

type Quadrant = NonNullable<DiagramSpec["quadrant"]>;

/** The circles as large as PowerPoint draws bubbles, or smaller (all by the same share) where names would not find a
 *  free place between them. */
function placed(q: Quadrant, plot: Box) {
  let best = placedAt(q, plot, 1);
  for (let k = 0.92; best.over > 1e-6 && k > 0.5; k -= 0.08) {
    const next = placedAt(q, plot, k);
    if (next.over < best.over - 1e-6) best = next;
  }
  return best;
}

function placedAt(q: Quadrant, plot: Box, k: number) {
  const largest = Math.max(0, ...q.points.map((p) => p.size ?? 0));
  const dots = q.points.map((p) => {
    const r = bubbleRadius(p.size, largest, Math.min(plot.w, plot.h)) * k;
    // A circle at an edge moves inward until it lies in the figure.
    return { r, x: clamp(plot.x + p.x * plot.w, plot.x + r, plot.x + plot.w - r), y: clamp(plot.y + (1 - p.y) * plot.h, plot.y + r, plot.y + plot.h - r) };
  });
  const circles = dots.map(boxOf);

  const [half, halfH] = [plot.w / 2, plot.h / 2];
  let over = 0; // how much is written over something (square inches)
  const areas = AREAS.map((key, i) => {
    const cell = { x: plot.x + (i % 2) * half, y: plot.y + Math.floor(i / 2) * halfH, w: half, h: halfH };
    const lines = q[key] ? readableLines(q[key], (l) => widthOf(l, AREA_PT) <= half - 0.2) ?? wrapToWidth(q[key], (half - 0.2) * 72, AREA_PT) : [];
    const [tw, th] = [Math.min(half - 0.2, Math.max(0, ...lines.map((l) => widthOf(l, AREA_PT))) + 0.04), lines.length * AREA_PT * LINE];
    const at = (right: boolean, below: boolean) => ({ align: right ? "right" as const : "left" as const, text: { x: right ? cell.x + half - 0.1 - tw : cell.x + 0.1, y: below ? cell.y + halfH - 0.06 - th : cell.y + 0.06, w: tw, h: th } });
    const hit = (b: Box) => circles.reduce((sum, c) => sum + overlapArea(b, c), 0);
    // The corners first, then along the top and the bottom.
    const along = [0.25, 0.5, 0.75].flatMap((s) => [false, true].map((below) => {
      const { text } = at(false, below);
      return { align: "left" as const, text: { ...text, x: text.x + s * (half - 0.2 - tw) } };
    }));
    const best = [at(false, false), at(true, false), at(false, true), at(true, true), ...along].reduce((a, b) => (hit(b.text) < hit(a.text) - 1e-6 ? b : a));
    over += hit(best.text);
    return { key, cell, lines, ...best };
  });

  const nameW = (label: string) => estTextWidth(label, POINT_PT) / 72 + 0.06;
  const h = POINT_PT * LINE;
  const inside = q.points.map((p, i) => {
    const box = { x: dots[i].x - nameW(p.label) / 2, y: dots[i].y - h / 2, w: nameW(p.label), h };
    const free = circles.every((c, j) => j === i || overlapArea(box, c) === 0);
    return p.label && free && Math.hypot(box.w / 2, (POINT_PT / 72) * 0.45) <= dots[i].r ? box : undefined;
  });
  const lines: Box[] = [{ x: plot.x + half - LINE_ROOM / 2, y: plot.y, w: LINE_ROOM, h: plot.h }, { x: plot.x, y: plot.y + halfH - LINE_ROOM / 2, w: plot.w, h: LINE_ROOM }];
  const beside = placePointLabels(dots.map((d, i) => ({ ...d, ...(inside[i] || !q.points[i].label ? {} : { label: { w: nameW(q.points[i].label), h } }) })), [...areas.filter((a) => a.lines.length).map((a) => a.text), ...lines], plot, "around");
  const points = q.points.map((p, i) => ({ ...dots[i], label: p.label, inside: !beside[i], side: beside[i]?.side ?? "r" as const, box: beside[i]?.box ?? inside[i] ?? circles[i] }));
  const names = points.filter((p) => p.label);
  over += names.reduce((sum, p, i) => sum + [...circles.filter((_, j) => !p.inside || points[j] !== p), ...areas.map((a) => a.text), ...names.slice(0, i).map((o) => o.box)].reduce((o, b) => o + overlapArea(p.box, b), 0), 0);
  return { areas, points, over };
}

/** @param region the region the figure will be fitted into (inches). Omitted → the full-slide layout. Where names find no
 *    free place, the text gives up its enlargement (figure-text) step by step. */
export function computeQuadrantBubbles(spec: DiagramSpec, contentTop: number, region?: { w: number; h: number }): QuadrantBubbles {
  let best = layoutAt(spec, contentTop, region, 1);
  for (const grow of region ? [1.1, 1.2, TEXT_SCALE] : []) {
    if (best.over <= 1e-6) break;
    const next = layoutAt(spec, contentTop, region, grow);
    if (next.over < best.over - 1e-6) best = next;
  }
  return best.lay;
}

function layoutAt(spec: DiagramSpec, contentTop: number, region: { w: number; h: number } | undefined, grow: number): { lay: QuadrantBubbles; over: number } {
  const q = spec.quadrant!;
  const yNames = [q.yHigh, q.yLow].map((t) => (t ? readableLines(t, (l) => widthOf(l, AXIS_PT) <= Y_NAME_W) ?? wrapToWidth(t, 72 * 1.2, AXIS_PT) : []));
  const yW = Math.max(0, ...yNames.flat().map((l) => widthOf(l, AXIS_PT))) + (yNames.flat().length ? 0.1 : 0);
  const note = q.sizeLabel ? sizeNote(q.sizeLabel) : "";
  const xNames = [q.xLow, q.xHigh];
  const rowH = AXIS_PT * LINE + 0.06;
  /** The note stands between the names of the x axis, or on a row of its own. */
  const noteBelow = (w: number) => !!note && xNames.some(Boolean) && w < widthOf(note, AXIS_PT) + 2 * Math.max(...xNames.map((t) => widthOf(t, AXIS_PT))) + 0.3;
  const footH = (w: number) => (xNames.some(Boolean) || note ? rowH : 0) + (noteBelow(w) ? rowH : 0);

  const fullH = Math.min(SLIDE_H - contentTop - 0.4, 5.4);
  const full = { minX: 0, minY: 0, maxX: SLIDE_W - 0.6, maxY: fullH };
  const fit = region && textRoom(region, TEXT_SCALE / grow);
  const size = fit ? chartLayoutSize(fit, { w: yW + MIN_PLOT.w + 2 * EDGE, h: MIN_PLOT.h + footH(fit.w - yW) + 2 * EDGE }, full) : { w: full.maxX, h: fullH };
  const [left, top] = [(SLIDE_W - size.w) / 2, contentTop + (SLIDE_H - contentTop - 0.4 - size.h) / 2];
  const w = size.w - yW - 2 * EDGE;
  const plot: Box = { x: left + EDGE + yW, y: top + EDGE, w, h: size.h - footH(w) - 2 * EDGE };

  const { areas, points, over } = placed(q, plot);

  const footY = plot.y + plot.h + 0.06;
  const words: QuadrantBubbles["words"] = [];
  yNames.forEach((l, i) => {
    const nh = l.length * AXIS_PT * LINE;
    if (l.length) words.push({ lines: l, align: "right", box: { x: plot.x - yW, y: i === 0 ? plot.y : plot.y + plot.h - nh, w: yW - 0.08, h: nh } });
  });
  const ends = xNames.map((t) => widthOf(t, AXIS_PT));
  xNames.forEach((t, i) => {
    const tw = Math.min(plot.w / 2, ends[i] + 0.1);
    if (t) words.push({ lines: [t], align: i === 0 ? "left" : "right", box: { x: i === 0 ? plot.x : plot.x + plot.w - tw, y: footY, w: tw, h: rowH - 0.06 } });
  });
  if (note) {
    const own = noteBelow(plot.w);
    const from = own || !q.xLow ? plot.x : plot.x + ends[0] + 0.1;
    const to = plot.x + plot.w - (own || !q.xHigh ? 0 : ends[1] + 0.1);
    words.push({ lines: [note], align: "center", box: { x: from, y: footY + (own ? rowH : 0), w: to - from, h: rowH - 0.06 } });
  }
  return { over, lay: { plot, areas, points, words, bbox: { minX: left, minY: top, maxX: left + size.w, maxY: top + size.h } } };
}

export function paintQuadrantBubbles(dt: DrawTarget, lay: QuadrantBubbles, theme: ThemeConfig, q: Quadrant): void {
  const ink = bareTextColor(theme);
  const page = theme.diagram_style.slide_bg ?? "#FFFFFF";
  const paint = quadrantPaint(q, theme);
  const { x, y, w, h } = lay.plot;
  const write = (lines: string[], box: Box, o: { pt: number; color: string; bold?: boolean; align: "left" | "center" | "right" }) =>
    dt.text(lines.map((t) => ({ text: t, fontSize: o.pt, fontFace: o.bold ? theme.fonts.heading : theme.fonts.body, color: o.color, bold: o.bold ?? false })), box,
      { align: o.align, valign: "middle", tight: true, ...(lines.length > 1 ? { softLines: true } : {}) });

  for (const a of lay.areas) {
    const { fill, ink: color } = paint.areas[a.key];
    if (!fill && !a.lines.length) continue;
    dt.beginGroup();
    if (fill) dt.shape("rect", a.cell, { fill, line: { color: fill, width: 0 } });
    if (a.lines.length) write(a.lines, a.text, { pt: AREA_PT, color, bold: true, align: a.align });
    dt.endGroup();
  }
  const middle = { color: theme.diagram_style.edge_color, width: 1, dash: true, arrow: false };
  dt.line({ x, y: y + h / 2 }, { x: x + w, y: y + h / 2 }, middle);
  dt.line({ x: x + w / 2, y }, { x: x + w / 2, y: y + h }, middle);
  const axis = { color: ink, width: 1.25, arrow: true };
  dt.line({ x, y: y + h }, { x: x + w, y: y + h }, axis);
  dt.line({ x, y: y + h }, { x, y }, axis);
  for (const t of lay.words) write(t.lines, t.box, { pt: AXIS_PT, color: ink, align: t.align });

  const order = lay.points.map((p, i) => ({ p, c: paint.points[i] })).sort((a, b) => b.p.r - a.p.r); // a small circle stays visible on a large one
  for (const { p, c } of order) {
    dt.beginGroup();
    dt.shape("circle", boxOf(p), { fill: c.fill, line: { color: page, width: 0.75 } });
    if (p.label && p.inside) write([p.label], p.box, { pt: POINT_PT, color: c.ink, bold: true, align: "center" });
    dt.endGroup();
  }
  for (const { p } of order) if (p.label && !p.inside) write([p.label], p.box, { pt: POINT_PT, color: ink, align: LABEL_ALIGN[p.side] });
}
