/**
 * diagram-roadmap.ts — a gantt chart with `style: roadmap`: the plan of a report page. Each section is a row group with
 * its name on the left; tasks that do not overlap share a row; a task's name stands inside its bar; the years and their
 * parts head the time axis; a milestone is a diamond with a line through the plan.
 *
 * Where a name goes: in its bar on one line, else on two, else beside the bar: on the right, or on the left where the axis
 * ends or where that saves a row. No other bar takes that place. The text is never set smaller for one bar: the size is the largest at which
 * the whole plan fits, and only a plan too tall for the smallest size is scaled down (the review then says so).
 *
 * Pure (R2).
 */
import type { Accents } from "./chart-own-colors";
import type { DiagramSpec } from "./schema";
import { estTextWidth, FIT_PAD, wrapToWidth, type Box, type DrawTarget } from "./draw-target";
import { breakLabel, readableLines } from "./figure-label-break";
import { TEXT_LINE_EM } from "./figure-text";
import { SLIDE_H, SLIDE_W } from "./layout-engine";
import { timeHeads, type TimeCell } from "./roadmap-dates";
import { barColors, phaseBand, phaseBox, phaseColors, taskColor } from "./roadmap-phases";
import { carryText, ganttStatusKey, inkOn, STATUS_LEGEND, type GanttColors } from "./series-colors";
import { bareTextColor, figureColorsOf, type ThemeConfig } from "./theme";

const SIZES = [14, 13, 12, 11, 10, 9];
const SPARE = 1.12; // typefaces set a text wider than estimated
const PAD = 0.07; // inches on each side of a text
const LEFT = 0.2;
const MAX_BAR_H = 0.5;
/** The air around the text of a bar, between rows, and above and below a section (inches): as it should be,
 *  in a low place, and in one so low that the parts of the years are left out too. */
interface Air { bar: number; row: number; section: number; cost: number; yearsOnly?: boolean }
const AIR: readonly Air[] = [{ bar: 0.08, row: 0.09, section: 0.06, cost: 0 }, { bar: 0.03, row: 0.05, section: 0.02, cost: 8 }, { bar: 0.03, row: 0.05, section: 0.02, cost: 14, yearsOnly: true }];
const SECTION_SHARE = 0.18; // of the width, at most, for the section names
/** Text of this size is read from a seat; more is a bonus that a name outside its bar or one more row is not worth. */
const READ_PT = 12;
const COST = { ptMissing: 10, ptToSpare: 1, beside: 25, row: 8 };

type Tasks = NonNullable<DiagramSpec["gantt"]>["tasks"];

export interface RoadmapText { lines: string[]; box: Box; align: "left" | "center" | "right" }
export interface RoadmapLayout {
  pt: number;
  smallPt: number;
  axis: { x0: number; x1: number; y0: number; y1: number };
  heads: { cells: (Box & { label: string })[]; top: boolean }[];
  phases: { box: Box; color: string; name: string[]; note: string[] }[];
  /** Vertical lines: where a cell of the heading ends, and at the milestones. */
  rules: { x: number; y0: number; y1: number; kind: "top" | "sub" | "milestone" }[];
  sections: { cell: Box; lines: string[]; box: Box }[];
  bars: { box: Box; color: string; inside: boolean; name: RoadmapText }[];
  milestones: { box: Box; color?: string; name: RoadmapText }[];
  legend: { box: Box; color: string; label: string }[];
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

const widthOf = (text: string, pt: number): number => (estTextWidth(text, pt) / 72) * SPARE;
const lineH = (pt: number): number => (pt * TEXT_LINE_EM) / 72;

/** `name` on two lines, unless the only way cuts a word (まと／め): then it reads better beside the bar. */
function inTwoLines(name: string, fits: (line: string) => boolean): string[] | undefined {
  const lines = breakLabel(name, 2, fits);
  return lines && /[ぁ-ゖ]$/.test(lines[0]) && /^[ぁ-ゖ]/.test(lines[1]) ? undefined : lines;
}

interface Placed { x0: number; x1: number; lines: string[]; inside: boolean; side: "left" | "right"; nameW: number; row: number; task: Tasks[number] }

const inDays = (heads: { sub: TimeCell[] }): boolean => heads.sub.length > 0 && heads.sub[0].to - heads.sub[0].from === 1;

/** Each task on the first row where its bar and its name are free. */
function inRows(tasks: Omit<Placed, "row">[]): { placed: Placed[]; rows: number } {
  const taken: { from: number; to: number }[][] = [];
  const placed = tasks.map((p): Placed => {
    const [from, to] = [p.x0 - (p.side === "left" ? p.nameW : 0), p.x1 + (p.side === "right" ? p.nameW : 0)];
    const free = taken.findIndex((row) => row.every((o) => to <= o.from + 1e-6 || from >= o.to - 1e-6));
    const row = free < 0 ? taken.length : free;
    (taken[row] ??= []).push({ from, to });
    return { ...p, row };
  });
  return { placed, rows: taken.length };
}

/** Every name in its best way, or names moved to their next way, one after the other, where that saves a row. */
function fewestRows(ways: Omit<Placed, "row">[][]): { placed: Placed[]; rows: number } {
  let pick = ways.map(() => 0);
  const rowsOf = (choice: number[]) => inRows(ways.map((w, i) => w[choice[i]]));
  let best = rowsOf(pick);
  for (let again = true; again;) {
    again = false;
    for (const [i, w] of ways.entries()) {
      for (let k = 1; k < w.length; k++) {
        const choice = pick.map((c, j) => (j === i ? k : c));
        const next = rowsOf(choice);
        if (next.rows < best.rows) [pick, best, again] = [choice, next, true];
      }
    }
  }
  return best;
}

function runsOf(tasks: Tasks): { label: string; tasks: Tasks }[] {
  const out: { label: string; tasks: Tasks }[] = [];
  for (const t of tasks) {
    const last = out[out.length - 1];
    if (last?.label === t.section) last.tasks.push(t);
    else out.push({ label: t.section, tasks: [t] });
  }
  return out;
}

/** The plan at one text size in `w` inches; the caller checks its height. */
function planAt(spec: DiagramSpec, w: number, pt: number, maxLines: 1 | 2, air: Air) {
  const g = spec.gantt!;
  const smallPt = pt >= READ_PT ? Math.max(READ_PT, pt - 1) : Math.max(9, pt - 1);
  const runs = runsOf(g.tasks);
  const names = runs.map((r) => {
    const fits = (l: string) => widthOf(l, pt) + 2 * PAD <= Math.max(0.6, w * SECTION_SHARE);
    return r.label ? readableLines(r.label, fits) ?? wrapToWidth(r.label, (w * SECTION_SHARE - 2 * PAD) * 72 / SPARE, pt) : [];
  });
  const sectionW = runs.some((r) => r.label) ? Math.max(...names.flat().map((l) => widthOf(l, pt))) + 2 * PAD + 0.06 : 0;
  const phases = g.phases ?? [];
  const minDay = Math.min(0, ...[...g.tasks, ...phases].map((t) => t.start));
  const maxDay = Math.max(1, ...[...g.tasks, ...phases].map((t) => t.end));
  const isMilestone = (t: Tasks[number]) => t.status.includes("milestone");
  const barH = maxLines * lineH(pt) + air.bar;
  const mark = Math.min(0.24, barH * 0.75);
  const x0 = LEFT + sectionW + (sectionW ? 0.06 : 0);
  const room = LEFT + w - x0;
  const headsTo = (day: number) => timeHeads(g.startDate, minDay, day, g.yearStart ?? 1, (label, share) => widthOf(label, pt) + 0.06 <= share * room);
  const all = headsTo(maxDay);
  // Under a heading of days a milestone stands in the middle of its day; under a longer one a day has no width.
  const lastMark = Math.max(-Infinity, ...g.tasks.filter(isMilestone).map((t) => t.start + 1));
  const daily = inDays(all) ? headsTo(Math.max(maxDay, lastMark)) : all;
  const heads = air.yearsOnly && all.top.length ? { ...all, sub: [] } : inDays(daily) ? daily : all;
  const markAt = (t: Tasks[number]) => t.start + (inDays(heads) ? 0.5 : 0);
  const x1 = LEFT + w - (g.tasks.some((t) => isMilestone(t) && markAt(t) >= heads.to) ? mark / 2 : 0);
  const xOf = (day: number) => x0 + ((day - heads.from) / (heads.to - heads.from)) * (x1 - x0);

  /** The ways to write a task's name, the best first. */
  const waysOf = (task: Tasks[number]): Omit<Placed, "row">[] => {
    const [a, b] = isMilestone(task) ? [xOf(markAt(task)) - mark / 2, xOf(markAt(task)) + mark / 2] : [xOf(task.start), Math.max(xOf(task.end), xOf(task.start) + 0.08)];
    const fits = (l: string) => widthOf(l, pt) + 2 * PAD <= b - a;
    const own = isMilestone(task) ? undefined : fits(task.name) ? [task.name] : maxLines > 1 ? inTwoLines(task.name, fits) : undefined;
    if (own) return [{ task, x0: a, x1: b, lines: own, inside: true, side: "right", nameW: 0 }];
    const [right, left] = [x1 - b, a - x0];
    const beside = (side: "left" | "right", lines: string[] | undefined) => {
      const nameW = lines ? Math.max(...lines.map((l) => widthOf(l, pt))) + 2 * PAD : Infinity;
      return lines && nameW <= (side === "right" ? right : left) ? [{ task, x0: a, x1: b, lines, inside: false, side, nameW }] : [];
    };
    const two = maxLines > 1 ? inTwoLines(task.name, (l) => widthOf(l, pt) + 2 * PAD <= right) : undefined;
    const ways = [...beside("right", [task.name]), ...beside("right", two), ...beside("left", [task.name])];
    if (ways.length) return ways;
    const side = right >= left ? "right" : "left"; // no place is wide enough: as many lines as it takes
    const nameW = Math.max(right, left);
    return [{ task, x0: a, x1: b, lines: wrapToWidth(task.name, Math.max(0.3, nameW - 2 * PAD) * 72 / SPARE, pt), inside: false, side, nameW }];
  };
  const sections = runs.map((r, i) => {
    const { placed, rows } = fewestRows(r.tasks.map(waysOf));
    return { lines: names[i], placed, rows, minH: Math.max(rows * (barH + air.row), names[i].length * lineH(pt)) + 2 * air.section };
  });

  const used = STATUS_LEGEND.filter((l) => g.tasks.some((t) => !isMilestone(t) && ganttStatusKey(t.status) === l.key && !taskColor(g, t)));
  const legend = used.length > 1 ? used : [];
  const band = phaseBand(phases, (f) => xOf(f.end) - xOf(f.start) - 0.03, pt, smallPt);
  const headH = band.height + (heads.top.length ? lineH(pt) + air.bar : 0) + (heads.sub.length ? lineH(smallPt) + air.bar / 2 : 0) + 0.04;
  const legendH = legend.length ? lineH(smallPt) + 0.08 : 0;
  const height = headH + sections.reduce((s, r) => s + r.minH, 0) + legendH;
  const bars = sections.flatMap((s) => s.placed).filter((p) => !isMilestone(p.task));
  // Rows that the bars alone would not need.
  const extraRows = sections.reduce((n, s) => n + s.rows - inRows(s.placed.map((q) => ({ ...q, nameW: 0 }))).rows, 0);
  const beside = bars.filter((p) => !p.inside).length / Math.max(1, bars.length);
  return { pt, smallPt, band, air, sectionW, x0, x1, xOf, heads, sections, barH, mark, legend, headH, legendH, height, isMilestone, beside, extraRows };
}
type Plan = ReturnType<typeof planAt>;

/** The best plan that fits in w x h: text of READ_PT first, then names in their bars and no row that only a name needs
 *  (tasks one after the other on two rows look like tasks side by side), then larger text. */
function bestPlan(spec: DiagramSpec, w: number, h: number): Plan | undefined {
  const cost = (p: Plan) => Math.max(0, READ_PT - p.pt) * COST.ptMissing + (SIZES[0] - Math.max(READ_PT, p.pt)) * COST.ptToSpare
    + p.beside * COST.beside + p.extraRows * COST.row + p.air.cost;
  return SIZES.flatMap((pt) => ([1, 2] as const).flatMap((lines) => AIR.map((air) => planAt(spec, w, pt, lines, air))))
    .filter((p) => p.height <= h + 1e-6)
    .reduce<Plan | undefined>((best, p) => (best && cost(best) <= cost(p) ? best : p), undefined);
}

/** @param region the region the chart will be fitted into (inches). Omitted → the full-slide layout. */
export function computeRoadmapLayout(spec: DiagramSpec, contentTop: number, colors: GanttColors, region?: { w: number; h: number }, look: { accents?: Accents; page?: string } = {}): RoadmapLayout {
  const g = spec.gantt!;
  const status = barColors(g, colors, look.accents);
  const w = Math.max(1, region ? region.w - 2 * FIT_PAD : SLIDE_W - 2 * LEFT);
  const h = Math.max(0.5, region ? region.h - 2 * FIT_PAD : SLIDE_H - contentTop - 0.4);
  let [k, plan] = [1, bestPlan(spec, w, h)];
  while (!plan && k < 8) plan = bestPlan(spec, w * (k *= 1.08), h * k);
  const p = plan ?? planAt(spec, w * k, SIZES[SIZES.length - 1], 1, AIR[AIR.length - 1]);

  // What is left of the height makes the rows taller, up to a bar that still looks like one.
  const rows = p.sections.reduce((s, r) => s + r.rows, 0);
  const more = Math.min(Math.max(0, h * k - p.height) / Math.max(1, rows), MAX_BAR_H - p.barH + 0.12);
  const barH = p.barH + Math.max(0, more) * 0.55;
  const rowH = p.barH + p.air.row + Math.max(0, more);
  const height = p.height + rows * Math.max(0, more);
  const top = contentTop + Math.max(0, (SLIDE_H - contentTop - 0.4 - height) / 2);

  const { xOf, x0, x1, heads } = p;
  const cellsOf = (list: TimeCell[], y: number, ch: number) => list.map((c) => ({ x: xOf(c.from), y, w: xOf(c.to) - xOf(c.from), h: ch, label: c.label }));
  const topH = heads.top.length ? lineH(p.pt) + p.air.bar : 0;
  const subH = heads.sub.length ? lineH(p.smallPt) + p.air.bar / 2 : 0;
  const [y0, y1] = [top + p.headH, top + height - p.legendH];

  const sections: RoadmapLayout["sections"] = [];
  const bars: RoadmapLayout["bars"] = [];
  const milestones: RoadmapLayout["milestones"] = [];
  let y = y0;
  for (const s of p.sections) {
    const sh = s.minH + s.rows * Math.max(0, more);
    if (s.lines.length) sections.push({ lines: s.lines, cell: { x: LEFT, y: y + 0.02, w: p.sectionW, h: sh - 0.04 }, box: { x: LEFT + PAD / 2, y, w: p.sectionW - PAD, h: sh } });
    const first = y + (sh - s.rows * rowH) / 2;
    for (const t of s.placed) {
      const cy = first + (t.row + 0.5) * rowH;
      const own = taskColor(g, t.task, look.accents);
      const nameBox = t.inside
        ? { x: t.x0 + PAD / 2, y: cy - barH / 2, w: t.x1 - t.x0 - PAD, h: barH }
        : { x: t.side === "right" ? t.x1 + PAD : t.x0 - t.nameW + PAD / 2, y: cy - rowH / 2, w: t.nameW - PAD * 1.5, h: rowH };
      const name: RoadmapText = { lines: t.lines, box: nameBox, align: t.inside ? "center" : t.side === "right" ? "left" : "right" };
      if (p.isMilestone(t.task)) {
        milestones.push({ box: { x: t.x0, y: cy - p.mark / 2, w: p.mark, h: p.mark }, name, ...(own || t.task.status.includes("crit") ? { color: carryText(own ?? status.crit) } : {}) });
      } else {
        const gap = Math.min(0.015, (t.x1 - t.x0) / 8); // two tasks that follow each other stay two bars
        bars.push({ box: { x: t.x0 + gap, y: cy - barH / 2, w: t.x1 - t.x0 - 2 * gap, h: barH }, color: carryText(own ?? status[ganttStatusKey(t.task.status)]), inside: t.inside, name });
      }
    }
    y += sh;
  }

  // The lines stop where a name stands beside its bar: a line through a text cannot be read.
  const beside = [...bars.filter((b) => !b.inside), ...milestones].map((b) => b.name.box);
  const rule = (x: number, to: number, kind: RoadmapLayout["rules"][number]["kind"]): RoadmapLayout["rules"] => {
    const holes = beside.filter((b) => x > b.x - 0.02 && x < b.x + b.w + 0.02).sort((a, b) => a.y - b.y);
    const out: RoadmapLayout["rules"] = [];
    let from = y0;
    for (const b of [...holes, { y: to, h: 0 }]) {
      if (Math.min(b.y, to) > from + 0.02) out.push({ x, y0: from, y1: Math.min(b.y, to), kind });
      from = Math.max(from, b.y + b.h);
    }
    return out;
  };
  const marksAt = milestones.map((m) => ({ x: m.box.x + m.box.w / 2, y: m.box.y }));
  const free = (x: number) => !marksAt.some((m) => Math.abs(m.x - x) < 0.03);
  const topEnds = heads.top.slice(0, -1).map((c) => xOf(c.to));
  const subEnds = heads.sub.slice(0, -1).map((c) => xOf(c.to)).filter((x) => !topEnds.some((t) => Math.abs(t - x) < 1e-6));
  const rules = [
    ...subEnds.filter(free).flatMap((x) => rule(x, y1, "sub")),
    ...topEnds.filter(free).flatMap((x) => rule(x, y1, "top")),
    ...marksAt.flatMap((m) => rule(m.x, m.y, "milestone")),
  ];

  const itemW = (label: string) => widthOf(label, p.smallPt) + 0.24 + 0.2;
  let lx = x1 - p.legend.reduce((s, l) => s + itemW(l.label), 0);
  const legend = p.legend.map((l) => {
    const box = { x: lx, y: y1 + 0.06, w: itemW(l.label), h: lineH(p.smallPt) };
    lx += box.w;
    return { box, color: carryText(status[l.key]), label: l.label };
  });
  const phaseFill = phaseColors(g, look.accents?.accent1 ?? status.planned, look.page ?? "#FFFFFF", look.accents);
  const phases = p.band.texts.map((t, i) => {
    const f = g.phases![i];
    return { box: phaseBox(p.band, t.row, y0 - 0.02 - p.band.height, xOf(f.start), xOf(f.end)), color: phaseFill[i], name: t.name, note: t.note };
  });
  return {
    pt: p.pt, smallPt: p.smallPt, axis: { x0, x1, y0, y1 },
    heads: [{ cells: cellsOf(heads.top, top, topH), top: true }, { cells: cellsOf(heads.sub, top + topH, subH), top: false }],
    phases, rules, sections, bars, milestones, legend,
    bbox: { minX: LEFT, minY: top, maxX: LEFT + w * k, maxY: top + height },
  };
}

export function paintRoadmap(dt: DrawTarget, lay: RoadmapLayout, theme: ThemeConfig): void {
  const { heading, body } = theme.fonts;
  const { surface, line } = figureColorsOf(theme);
  const ink = bareTextColor(theme);
  const none = (color: string) => ({ color, width: 0 });
  const text = (lines: string[], box: Box, o: { pt: number; color: string; bold?: boolean; face?: string; align?: "left" | "center" | "right" }) =>
    dt.text(lines.map((t) => ({ text: t, fontSize: o.pt, fontFace: o.face ?? body, color: o.color, bold: o.bold ?? false })), box,
      { align: o.align ?? "center", valign: "middle", shrink: true, ...(lines.length > 1 ? { softLines: true } : {}) });

  for (const { cells, top } of lay.heads) {
    for (const c of cells) {
      dt.beginGroup();
      if (top) dt.shape("rect", { x: c.x + 0.015, y: c.y, w: c.w - 0.03, h: c.h }, { fill: surface.fill, line: none(surface.fill) });
      if (c.label) text([c.label], c, top ? { pt: lay.pt, color: surface.ink, bold: true, face: heading } : { pt: lay.smallPt, color: ink });
      dt.endGroup();
    }
  }
  for (const f of lay.phases) {
    const color = inkOn(f.color);
    dt.beginGroup();
    dt.shape("rect", f.box, { fill: f.color, line: none(f.color) });
    dt.text([...f.name.map((t) => ({ text: t, fontSize: lay.pt, fontFace: heading, color, bold: true })), ...f.note.map((t) => ({ text: t, fontSize: lay.smallPt, fontFace: body, color, bold: false }))],
      { x: f.box.x + 0.035, y: f.box.y, w: f.box.w - 0.07, h: f.box.h }, { align: "center", valign: "middle", shrink: true });
    dt.endGroup();
  }
  for (const r of lay.rules) {
    dt.line({ x: r.x, y: r.y0 }, { x: r.x, y: r.y1 }, r.kind === "milestone" ? { color: ink, width: 1.25, dash: true, arrow: false } : { color: line, width: r.kind === "top" ? 1 : 0.5, dash: r.kind === "sub", arrow: false });
  }
  lay.sections.forEach((s, i) => {
    dt.beginGroup();
    dt.shape("rect", s.cell, { fill: surface.fill, line: none(surface.fill) });
    text(s.lines, s.box, { pt: lay.pt, color: surface.ink, bold: true, face: heading });
    if (i > 0) dt.line({ x: lay.axis.x0, y: s.box.y }, { x: lay.axis.x1, y: s.box.y }, { color: line, width: 0.5, arrow: false });
    dt.endGroup();
  });
  for (const b of lay.bars) {
    const on = inkOn(b.color);
    dt.beginGroup();
    dt.shape("rect", b.box, { fill: b.color, line: none(b.color) });
    text(b.name.lines, b.name.box, { pt: lay.pt, color: b.inside ? on : ink, bold: b.inside, align: b.name.align });
    dt.endGroup();
  }
  for (const m of lay.milestones) {
    dt.beginGroup();
    dt.shape("diamond", m.box, { fill: m.color ?? ink, line: none(m.color ?? ink) });
    text(m.name.lines, m.name.box, { pt: lay.pt, color: ink, bold: true, align: m.name.align });
    dt.endGroup();
  }
  for (const l of lay.legend) {
    const s = l.box.h * 0.6;
    dt.beginGroup();
    dt.shape("rect", { x: l.box.x, y: l.box.y + (l.box.h - s) / 2, w: s, h: s }, { fill: l.color, line: none(l.color) });
    text([l.label], { x: l.box.x + s + 0.06, y: l.box.y, w: l.box.w - s - 0.1, h: l.box.h }, { pt: lay.smallPt, color: ink, align: "left" });
    dt.endGroup();
  }
}
