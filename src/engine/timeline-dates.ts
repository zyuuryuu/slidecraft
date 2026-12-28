/**
 * timeline-dates.ts — where the periods of a timeline stand in time, read from the names they already have.
 *
 * 「2012年 創業」「2015年 宅配」「2023年 工場」 at equal distances show three and eight years as the same step. When every
 * name begins with a date, later ones after earlier ones, the distances follow the dates. Names without dates (phases,
 * quarters, ranges such as 「2012〜2015」) keep equal distances: half a scale would mislead more than none.
 *
 * Pure (R2).
 */

const YEAR = /^\s*(\d{4})(?:\s*年度?(?:\s*(\d{1,2})\s*月(?:\s*(\d{1,2})\s*日)?)?|[/.-](\d{1,2})(?:[/.-](\d{1,2}))?)?(?![\d/.-])/;
const MONTH = /^\s*(\d{1,2})\s*月(?:\s*(\d{1,2})\s*日)?/;
/** After the date: a range, or a part of the year this module does not place. */
const NOT_A_POINT = /^\s*(?:[〜～~–—―-]|から|[上下]半?期|[前後]半|[春夏秋冬]|[Qq]\d|第|[1-4]Q|[年月日]|[人件円個台店社名本回%％万億]|ヶ|か月)/;

interface Dated { kind: "year" | "month"; at: number; date: string; rest: string }

function dateOf(label: string): Dated | undefined {
  const y = YEAR.exec(label);
  const m = y ? undefined : MONTH.exec(label);
  const hit = y ?? m;
  if (!hit) return undefined;
  const [year, month, day] = y ? [Number(y[1]), Number(y[2] ?? y[4] ?? 1), Number(y[3] ?? y[5] ?? 1)] : [0, Number(hit[1]), Number(hit[2] ?? 1)];
  const rest = label.slice(hit[0].length);
  if ((y && (year < 1000 || year > 2999)) || month < 1 || month > 12 || day < 1 || day > 31 || NOT_A_POINT.test(rest)) return undefined;
  return { kind: y ? "year" : "month", at: year * 12 + month - 1 + (day - 1) / 31, date: hit[0].trim(), rest: rest.replace(/^[\s:：]+/, "").trim() };
}

export interface TimeScale {
  /** The place of each period, 0 to 1. */
  at: number[];
  /** The smallest distance between two of them. */
  step: number;
}

/** Each name as the lines of its date and what happened then; undefined unless every name begins with a date. */
export function datedNames(labels: readonly string[]): string[][] | undefined {
  const dates = labels.map(dateOf);
  return dates.every((d): d is Dated => d !== undefined) ? dates.map(({ date, rest }) => (rest ? [date, rest] : [date])) : undefined;
}

/** The time scale of the periods called `labels`; undefined when the names are no dates in order, or the dates are evenly
 *  spaced anyway. */
export function timeScale(labels: readonly string[]): TimeScale | undefined {
  const dates = labels.map(dateOf);
  if (dates.length < 3 || !dates.every((d): d is Dated => d !== undefined && d.kind === dates[0]!.kind)) return undefined;
  const steps = dates.slice(1).map((d, i) => d.at - dates[i].at);
  const [least, most] = [Math.min(...steps), Math.max(...steps)];
  if (least <= 0 || most / least < 1.05) return undefined;
  const [first, last] = [dates[0].at, dates[dates.length - 1].at];
  return { at: dates.map((d) => (d.at - first) / (last - first)), step: least / (last - first) };
}
