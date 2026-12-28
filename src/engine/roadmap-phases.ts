/**
 * roadmap-phases.ts — the band of phases under the years of a plan (`gantt.phases` with `style: roadmap`), and the
 * colours of bars and phases (`gantt.colors`, by task, section or phase name).
 *
 * A phase spans its days on the plan's own time axis; its name is bold with the note below. The colour grows deeper from
 * phase to phase. Phases that overlap stand on two rows. Pure (R2).
 */
import { colorProblems, ownColor, type Accents } from "./chart-own-colors";
import { estTextWidth, wrapToWidth, type Box } from "./draw-target";
import { breakLabel } from "./figure-label-break";
import { TEXT_LINE_EM } from "./figure-text";
import type { Gantt } from "./schema-charts";
import { BUILTIN_SERIES, carryText, colorDistance, type GanttColors } from "./series-colors";
import { mix } from "./table-colors";

export type Phase = NonNullable<Gantt["phases"]>[number];

const SPARE = 1.12; // typefaces set a text wider than estimated
const PAD = 0.07;
const GAP = 0.05; // under the band, and between two rows of it
const DISTINCT = 20; // two bar colours closer than this look like one (colorDistance)
const FIRST = 0.18; // how much of the colour the first phase takes

const widthOf = (t: string, pt: number) => (estTextWidth(t, pt) / 72) * SPARE;
const lineH = (pt: number) => (pt * TEXT_LINE_EM) / 72;

export interface PhaseText { name: string[]; note: string[]; row: number }
export interface PhaseBand { texts: PhaseText[]; rowH: number; height: number }

function linesIn(text: string, w: number, pt: number): string[] {
  const fits = (l: string) => widthOf(l, pt) + 2 * PAD <= w;
  if (!text) return [];
  return fits(text) ? [text] : breakLabel(text, 2, fits) ?? wrapToWidth(text, Math.max(0.2, w - 2 * PAD) * 72 / SPARE, pt);
}

/** The lines of each phase in the width of its days, and the height of the band. */
export function phaseBand(phases: readonly Phase[], widthOfPhase: (p: Phase) => number, pt: number, notePt: number): PhaseBand {
  const rows: Phase[][] = [];
  const texts = phases.map((p): PhaseText => {
    const free = rows.findIndex((r) => r.every((o) => p.end <= o.start || p.start >= o.end));
    const row = free < 0 ? rows.length : free;
    (rows[row] ??= []).push(p);
    const w = widthOfPhase(p);
    return { name: linesIn(p.name, w, pt), note: linesIn(p.note, w, notePt), row };
  });
  const rowH = Math.max(0, ...texts.map((t) => t.name.length * lineH(pt) + t.note.length * lineH(notePt))) + 0.08;
  return { texts, rowH, height: phases.length ? rows.length * (rowH + GAP) : 0 };
}

/** Where a phase on `row` of a band that starts at `top` stands, `x0` to `x1`. */
export const phaseBox = (band: PhaseBand, row: number, top: number, x0: number, x1: number): Box =>
  ({ x: x0 + 0.015, y: top + GAP / 2 + row * (band.rowH + GAP), w: Math.max(0.02, x1 - x0 - 0.03), h: band.rowH });

/** The colour of each phase: the one written for its name, else `base`, deeper from the first to the last. */
export function phaseColors(g: Gantt, base: string, page: string, accents?: Accents): string[] {
  const phases = g.phases ?? [];
  const order = [...phases].sort((a, b) => a.start - b.start);
  const depth = (p: Phase) => (phases.length < 2 ? FIRST : FIRST + ((1 - FIRST) * order.indexOf(p)) / (phases.length - 1));
  return phases.map((p) => carryText(ownColor(g.colors, p.name, accents) ?? `#${mix(page.replace("#", ""), base.replace("#", ""), depth(p))}`));
}

/** The colour written for a task, else for its section. */
export const taskColor = (g: Gantt, task: Gantt["tasks"][number], accents?: Accents): string | undefined =>
  ownColor(g.colors, task.name, accents) ?? ownColor(g.colors, task.section, accents);

/** The colours by status next to the written ones: a planned bar must not look like a bar with a written colour. */
export function barColors(g: Gantt, colors: GanttColors, accents?: Accents): GanttColors {
  const own = g.tasks.flatMap((t) => taskColor(g, t, accents) ?? []);
  const crit = g.tasks.some((t) => t.status.includes("crit")) ? [colors.crit] : [];
  const free = [colors.planned, ...Object.values(accents ?? {}), ...BUILTIN_SERIES].find((c) => [...own, ...(c === colors.planned ? [] : crit)].every((o) => colorDistance(o, c) >= DISTINCT));
  return free && free !== colors.planned ? { ...colors, planned: free } : colors;
}

/** The settings that take no effect, in words for the review list. */
export function roadmapProblems(g: Gantt): string[] {
  const written = [...(g.colors ? ["colors（棒の色）"] : []), ...(g.phases?.length ? ["phases（段階の帯）"] : [])];
  if (g.style !== "roadmap") return written.length ? [`${written.join("と")}は、style: roadmap のときだけ表示します`] : [];
  const empty = (g.phases ?? []).filter((p) => p.end <= p.start).map((p) => p.name || "（名前なし）");
  return [
    ...colorProblems(g.colors, [...g.tasks.flatMap((t) => [t.name, t.section]), ...(g.phases ?? []).map((p) => p.name)].filter(Boolean)),
    ...(empty.length ? [`phases（段階）の end が start より後になっていません: ${empty.join(" / ")}`] : []),
  ];
}
