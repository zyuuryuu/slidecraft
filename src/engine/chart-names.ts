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

/** The name in two lines as even as the line-break rules allow; [name] when it has no place to break, or would leave one
 *  character on a line of its own (「販管／費」). */
export function twoLines(name: string): string[] {
  const full = estTextWidth(name, NAME_PT);
  for (let w = full / 2; w < full; w += NAME_PT / 4) {
    const lines = wrapToWidth(name, w, NAME_PT, {});
    if (lines.length === 2 && lines.every((l) => [...l.trim()].length > 1) && breaksBetween(lines[0], name.slice(lines[0].length))) return lines;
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
const LEGEND_SPARE = 0.04; // a typeface a little wider than the estimate

/** The legend's columns in `room` inches: at the usual distance, or as close as the names allow when that saves a row. */
export function legendColumns(names: readonly string[], room: number): { pitch: number; perRow: number } {
  const fit = (pitch: number) => ({ pitch, perRow: Math.max(1, Math.floor(room / pitch + 1e-9)) });
  const rows = (c: { perRow: number }) => Math.ceil(names.length / c.perRow);
  const widest = Math.max(0, ...names.map((n) => estTextWidth(n, NAME_PT) / 72));
  const [usual, close] = [fit(LEGEND_PITCH), fit(Math.min(LEGEND_PITCH, LEGEND_KEY_W + widest + LEGEND_GAP))];
  return rows(close) < rows(usual) ? close : usual;
}

export interface LegendPlace { x: number; w: number; row: number }

/** Where the entries of a legend stand, x from the frame's left edge: in columns under the plot (`plot`), or, when that
 *  saves rows, each as wide as its own name, under the plot or under the whole frame (as PowerPoint sets a legend). */
export function placeLegend(names: readonly string[], plot: { x: number; w: number }, frame: { x: number; w: number }): { rows: number; places: LegendPlace[] } {
  const { pitch, perRow } = legendColumns(names, plot.w);
  const columns = names.map((_, i) => ({ x: plot.x + (i % perRow) * pitch, w: Math.min(LEGEND_NAME_MAX, pitch - LEGEND_KEY_W), row: Math.floor(i / perRow) }));
  const flow = (room: { x: number; w: number }): LegendPlace[] => {
    let [x, row] = [0, 0];
    return names.map((n) => {
      const w = Math.min(LEGEND_NAME_MAX, estTextWidth(n, NAME_PT) / 72 + LEGEND_SPARE);
      if (x > 0 && x + LEGEND_KEY_W + w > room.w) [x, row] = [0, row + 1];
      const at = { x: room.x + x, w, row };
      x += LEGEND_KEY_W + w + LEGEND_GAP;
      return at;
    });
  };
  const rowsOf = (l: readonly LegendPlace[]) => (l.length ? l[l.length - 1].row + 1 : 0);
  const places = [columns, flow(plot), flow(frame)].reduce((a, b) => (rowsOf(b) < rowsOf(a) ? b : a));
  return { rows: rowsOf(places), places };
}

/** Words beside or over a chart in lines at most `w` inches wide, broken between phrases: at most one line
 *  more than without, so that a number keeps its unit. PowerPoint does not wrap these boxes again, so the lines may use all of `w`. */
export function wrapWords(text: string, w: number, pt: number): string[] {
  return text.split("\n").flatMap((l) => {
    const plain = wrapToWidth(l.trim(), w * 72, pt, {}); // {}: no line begins with 、
    return plain.length < 2 ? plain : (phraseLines(l.trim(), (w * 72) / SLACK, pt, plain.length + 1, false) ?? plain).map((t) => t.trim());
  }).filter(Boolean);
}
