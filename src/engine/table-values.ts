/**
 * table-values.ts — what a table cell's text says as a value: a number (`1.2 億`, `△5%`), a step of a common word
 * scale (低・中・高), or a rating written as a partly filled circle (○◔◑◕●). The colour scale, the in-row bars and the
 * drawn ratings (table-scale.ts, table-visuals.ts, ADR-0052) all read cells through this module (R8). Pure (R2).
 */
import { inlinePlainText } from "./md-inline";

const NUMBER_RE = /^(?:約|計)?\s*([+\-−±△▲])?\s*[¥￥$€£]?\s*(\d[\d,]*(?:\.\d+)?|\.\d+)\s*([^\d\s][^\d]{0,7})?$/;
/** "nothing here" marks, which are no value but no mistake either. */
const NOTHING_RE = /^(?:[-−–—ー]|N\/A|n\/a|なし)?$/;
const UNITS: readonly (readonly [string, number])[] = [
  ["兆", 1e12], ["億", 1e8], ["千万", 1e7], ["百万", 1e6], ["万", 1e4], ["千", 1e3], ["T", 1e12], ["G", 1e9], ["M", 1e6], ["k", 1e3], ["K", 1e3],
];

/** The number a cell says, its Japanese or metric unit applied, `△` / `▲` = minus; undefined when it is not one number. */
export function cellNumber(text: string): number | undefined {
  const m = NUMBER_RE.exec(inlinePlainText(text).trim());
  if (!m) return undefined;
  const unit = UNITS.find(([u]) => m[3]?.startsWith(u))?.[1] ?? 1;
  return (m[1] && "-−△▲".includes(m[1]) ? -1 : 1) * Number(m[2].replace(/,/g, "")) * unit;
}

/** Whether the values say how something changed: one is negative, or written with a plus sign. */
export const areChanges = (cells: readonly { text: string; value?: number }[]): boolean =>
  cells.some((c) => c.value !== undefined && (c.value < 0 || /^\+/.test(inlinePlainText(c.text).trim())));

/** The parts of a bar split into shares, written `61 / 27 / 12`; undefined when the cell is not two or more amounts. */
export function cellShares(text: string): { value: number; text: string }[] | undefined {
  const parts = shareNames(text).map((t) => ({ text: t, value: cellNumber(t) }));
  return parts.length > 1 && parts.every((p) => p.value !== undefined && p.value >= 0) && parts.some((p) => p.value! > 0)
    ? parts.map((p) => ({ text: p.text, value: p.value! })) : undefined;
}

/** What stands between the slashes; in a header, the names of the parts. */
export const shareNames = (text: string): string[] => inlinePlainText(text).split(/[/／]/).map((t) => t.trim());

export const saysNothing = (text: string): boolean => NOTHING_RE.test(inlinePlainText(text).trim());

// Lowest first; a slot holds the words that mean the same step.
const WORD_SCALES: readonly (readonly (readonly string[])[])[] = [
  [["低", "低い"], ["中", "中程度", "普通"], ["高", "高い"]],
  [["小", "小さい"], ["中", "中程度", "普通"], ["大", "大きい"]],
  [["弱", "弱い"], ["中", "中程度", "普通"], ["強", "強い"]],
  [["少", "少ない"], ["中", "中程度", "普通"], ["多", "多い"]],
  [["low", "l"], ["medium", "mid", "m"], ["high", "h"]],
  [["×", "✕", "✗"], ["△"], ["○", "〇", "◯"], ["◎"]],
];

/** The cells as numbers; when none is a number, as steps of the word scale that knows them all. undefined = no value. */
export function cellValues(texts: readonly string[]): (number | undefined)[] {
  const numbers = texts.map(cellNumber);
  if (numbers.some((n) => n !== undefined)) return numbers;
  const scale = wordScale(texts);
  return plainWords(texts).map((w) => {
    const i = scale ? scale.findIndex((step) => step.includes(w)) : -1;
    return i < 0 ? undefined : i;
  });
}

const plainWords = (texts: readonly string[]) => texts.map((t) => inlinePlainText(t).trim().toLowerCase());
function wordScale(texts: readonly string[]) {
  const said = plainWords(texts).filter((w) => !saysNothing(w));
  return said.length > 0 ? WORD_SCALES.find((s) => said.every((w) => s.some((step) => step.includes(w)))) : undefined;
}

/** The highest step of the words' scale: 中 stays in the middle where no cell says 高. undefined for numbers. */
export const topStep = (texts: readonly string[]): number | undefined => {
  const scale = texts.some((t) => cellNumber(t) !== undefined) ? undefined : wordScale(texts);
  return scale && scale.length - 1;
};

/** The rating glyphs, by how much of the circle is filled (quarters). */
export const RATING_GLYPHS = ["○", "◔", "◑", "◕", "●"] as const;
const QUARTERS: Readonly<Record<string, number>> = { "○": 0, "◯": 0, "〇": 0, "◔": 1, "◑": 2, "◐": 2, "◕": 3, "●": 4 };
const RATING_RE = /^([○◯〇◔◑◐◕●])(?:\s+(\S.*))?$/;

/** A rating: the filled quarters, and the words written after the circle. */
export interface CellRating { quarters: number; rest: string }

/** The rating a cell starts with. `○` and `●` alone are also plain "yes" marks, so ask hasRatings first. */
export function cellRating(text: string): CellRating | undefined {
  const m = RATING_RE.exec(text.trim());
  return m ? { quarters: QUARTERS[m[1]], rest: m[2] ?? "" } : undefined;
}

/** A table rates with circles once any cell has a partly filled one; then its `○` and `●` are ratings too. */
export const hasRatings = (rows: readonly (readonly string[])[]): boolean =>
  rows.some((row) => row.some((t) => { const q = cellRating(t)?.quarters; return q !== undefined && q > 0 && q < 4; }));
