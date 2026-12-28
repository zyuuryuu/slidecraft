/**
 * chart-names.ts — the category names under an upright chart, in one or two lines (#1097).
 *
 * A name stays on one line while its slot is wide enough. When it is not, the chart used to be laid out wider and then
 * drawn smaller, with all its text; two lines keep the size. The legend below follows the same idea: its entries move
 * together before they take another row. Pure (R2).
 */
import { estTextWidth, isCjkCode, wrapToWidth } from "./draw-target";
import { phraseLines, SLACK } from "./phrase-break";

export const NAME_PT = 9;
/** Widest line of a name (inches); a longer one is shrunk into it. */
export const NAME_LINE_MAX = 1.4;
/** What a second line adds below the plot. */
export const NAME_LINE_H = 0.17;
/** Space between the names of two neighbours. */
const NAME_GAP = 0.08;

/** May a line end after `head` when the text goes on with `tail`? Never inside a Latin word or a number. */
function breaksBetween(head: string, tail: string): boolean {
  const [end, start] = [head[head.length - 1], tail[0]];
  return start === " " || end === "-" || isCjkCode(end.charCodeAt(0)) || isCjkCode(start.charCodeAt(0));
}

/** The name in two lines as even as the line-break rules allow; [name] when it has no place to break. */
export function twoLines(name: string): string[] {
  const full = estTextWidth(name, NAME_PT);
  for (let w = full / 2; w < full; w += NAME_PT / 4) {
    const lines = wrapToWidth(name, w, NAME_PT, {});
    if (lines.length === 2 && breaksBetween(lines[0], name.slice(lines[0].length))) return lines;
  }
  return [name];
}

const width = (lines: readonly string[]) => Math.min(NAME_LINE_MAX, Math.max(0, ...lines.map((l) => estTextWidth(l, NAME_PT) / 72)));

/** The slot width (inches) in which no name reaches its neighbour. */
export const nameSlot = (cats: readonly string[], rows: 1 | 2): number =>
  Math.max(0, ...cats.map((c) => width(rows === 2 ? twoLines(c) : [c]))) + NAME_GAP;

/** The lines of a name in a slot of this width: a name that fits stays on one line. */
export const nameLines = (name: string, slot: number): string[] =>
  estTextWidth(name, NAME_PT) / 72 <= slot - NAME_GAP + 1e-9 ? [name] : twoLines(name);

/** The usual distance between two legend entries, what an entry needs beside its name, and the widest name. */
export const LEGEND_PITCH = 1.7;
export const LEGEND_KEY_W = 0.28;
export const LEGEND_NAME_MAX = 1.4;
const LEGEND_GAP = 0.17;

/** The legend's columns in `room` inches: at the usual distance, or as close as the names allow when that saves a row. */
export function legendColumns(names: readonly string[], room: number): { pitch: number; perRow: number } {
  const fit = (pitch: number) => ({ pitch, perRow: Math.max(1, Math.floor(room / pitch + 1e-9)) });
  const rows = (c: { perRow: number }) => Math.ceil(names.length / c.perRow);
  const widest = Math.max(0, ...names.map((n) => estTextWidth(n, NAME_PT) / 72));
  const [usual, close] = [fit(LEGEND_PITCH), fit(Math.min(LEGEND_PITCH, LEGEND_KEY_W + widest + LEGEND_GAP))];
  return rows(close) < rows(usual) ? close : usual;
}

/** Words beside or over a chart in lines at most `w` inches wide, broken between phrases: at most one line
 *  more than without, so that a number keeps its unit. PowerPoint does not wrap these boxes again, so the lines may use all of `w`. */
export function wrapWords(text: string, w: number, pt: number): string[] {
  return text.split("\n").flatMap((l) => {
    const plain = wrapToWidth(l.trim(), w * 72, pt, {}); // {}: no line begins with 、
    return plain.length < 2 ? plain : (phraseLines(l.trim(), (w * 72) / SLACK, pt, plain.length + 1, false) ?? plain).map((t) => t.trim());
  }).filter(Boolean);
}
