/**
 * roadmap-dates.ts — the heading of a roadmap (a gantt chart with `style: roadmap`): calendar cells over the time axis.
 * Years over halves, quarters or months, or months over weeks or days: the finest division whose names still fit.
 * The axis runs from the start to the end of such a cell, so no cell is cut.
 *
 * Pure (R2): dates via Date.UTC, no time zone.
 */
const DAY = 86400000;

/** "2027-04-01" → days since 1970, or null. */
export function dateToDay(s: string): number | null {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY) : null;
}

/** Days from the project start. */
export interface TimeCell { from: number; to: number; label: string }
export interface TimeHeads { from: number; to: number; top: TimeCell[]; sub: TimeCell[] }

/** Lengths of a cell: a number of months (counted from the first month of the year), a week from Monday, a day. */
type Unit = 12 | 6 | 3 | 1 | "week" | "day";
const PAIRS: readonly (readonly [Unit, Unit | undefined])[] = [[1, "day"], [1, "week"], [12, 1], [12, 3], [12, 6], [12, undefined]];
const MAX_SUB = 14; // more cells than this are a ruler, not a heading

const monthStart = (index: number): number => Date.UTC(Math.floor(index / 12), ((index % 12) + 12) % 12, 1) / DAY;

/** The cells of one unit that cover days `a`..`b` (days since 1970). */
function cells(unit: Unit, a: number, b: number, yearStart: number): { at: number; to: number; month: number }[] {
  const out: { at: number; to: number; month: number }[] = [];
  if (typeof unit !== "number") {
    const step = unit === "week" ? 7 : 1;
    const back = unit === "week" ? (((a + 3) % 7) + 7) % 7 : 0; // 1970-01-01 is a Thursday
    for (let at = a - back; at < b || out.length === 0; at += step) out.push({ at, to: at + step, month: 0 });
    return out;
  }
  const d = new Date(a * DAY);
  const shift = yearStart - 1;
  const month = d.getUTCFullYear() * 12 + d.getUTCMonth() - shift;
  for (let m = month - (((month % unit) + unit) % unit) + shift; monthStart(m) < b || out.length === 0; m += unit) {
    out.push({ at: monthStart(m), to: monthStart(m + unit), month: m });
  }
  return out;
}

/** The names of a cell, the most telling first. */
function namesOf(unit: Unit, at: number, month: number, yearStart: number, first: boolean): string[] {
  const d = new Date(at * DAY);
  const [year, m] = [Math.floor(month / 12), (month % 12) + 1];
  switch (unit) {
    case 12: return [yearStart === 1 ? `${year}年` : `${year}年度`];
    case 6: return [(month - yearStart + 1) % 12 === 0 ? "上期" : "下期"];
    case 3: return [`${m}〜${((m + 1) % 12) + 1}月`];
    case 1: return first || m === 1 ? [`${year}年${m}月`, `${m}月`] : [`${m}月`];
    case "week": return [`${d.getUTCMonth() + 1}/${d.getUTCDate()}`];
    case "day": return [`${d.getUTCDate()}`];
  }
}

/** Cells of `step` days for a plan without a start date. */
function countedHeads(maxDay: number, fits: (label: string, share: number) => boolean): TimeHeads {
  const cellsOf = (step: number) => Array.from({ length: Math.ceil(maxDay / step) }, (_, i) => ({ from: i * step, to: (i + 1) * step, label: step === 1 ? `${i + 1}日` : `${i * step + 1}〜${(i + 1) * step}日` }));
  const steps = [1, 5, 10, 30, 60, 90, 180, 360];
  const sub = steps.map(cellsOf).find((c) => c.length <= MAX_SUB && c.every((x) => fits(x.label, 1 / c.length))) ?? [{ from: 0, to: maxDay, label: "" }];
  return { from: 0, to: sub[sub.length - 1].to, top: [], sub };
}

/** The heading over the days `minDay`..`maxDay` after `startDate`. `fits(label, share)`: does the text fit in a cell
 *  that takes this share of the axis. `yearStart`: the month a (fiscal) year starts with. */
export function timeHeads(startDate: string, minDay: number, maxDay: number, yearStart: number, fits: (label: string, share: number) => boolean): TimeHeads {
  const base = dateToDay(startDate);
  if (base === null) return countedHeads(maxDay, fits);
  const [a, b] = [base + minDay, base + Math.max(maxDay, minDay + 1)];
  const headsFor = ([top, sub]: readonly [Unit, Unit | undefined]): (TimeHeads & { ok: boolean }) => {
    const fine = cells(sub ?? top, a, b, yearStart);
    const [from, to] = [fine[0].at, fine[fine.length - 1].to];
    let ok = !sub || fine.length <= MAX_SUB;
    const named = (unit: Unit, must: boolean) => (c: { at: number; to: number; month: number }, i: number): TimeCell => {
      const [start, end] = [Math.max(c.at, from), Math.min(c.to, to)];
      const label = namesOf(unit, c.at, c.month, yearStart, i === 0).find((n) => fits(n, (end - start) / (to - from)));
      if (must && label === undefined) ok = false;
      return { from: start - base, to: end - base, label: label ?? "" };
    };
    const heads = {
      from: from - base, to: to - base,
      top: cells(top, from, to, yearStart).map(named(top, false)),
      sub: sub ? fine.map(named(sub, true)) : [],
    };
    return { ...heads, ok };
  };
  const all = PAIRS.map(headsFor);
  const { from, to, top, sub } = all.find((h) => h.ok) ?? all[all.length - 1];
  return { from, to, top, sub };
}
