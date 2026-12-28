/**
 * table-measure.ts — how wide the text of a table's cells is, line by line, and which cells hold a number or a label that
 * must stay whole. Read by table-layout (widths, row heights, text size); split out of it (R1). Pure (R2).
 */
import { cellPlainLines, inlinePlainText } from "./md-inline";
import type { MeasuredCell } from "./table-columns";
import { cellNumber, cellRating, cellShares, hasRatings } from "./table-values";
import { isAnchor, tableGrid, type TableCell } from "./table-merge";

// East-Asian wide ranges (CJK ideographs, kana, hangul, fullwidth forms, …) count as 2
// display columns; everything else counts as 1. Good enough for column-weight purposes.
const WIDE_RANGES: Array<[number, number]> = [
  [0x1100, 0x115f],
  // Signs a Japanese font draws as wide as a kanji: ※, arrows, ○●△▼ …, ★☆.
  [0x203b, 0x203b],
  [0x2190, 0x2193],
  [0x25a0, 0x25ff],
  [0x2605, 0x2606],
  [0x2e80, 0xa4cf],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe30, 0xfe4f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
];

function displayWidth(text: string): number {
  let w = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    w += WIDE_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi) ? 2 : 1;
  }
  return w;
}

// A number with a unit is still a number ("1,200,000 円", "3.2 日間"). Years, months and days stay out: "2027年" is a label.
export const NUMERIC_RE = /^[+\-−±△▲]?\s*[¥￥$€£]?[\d,]+(\.\d+)?\s*(?:%|％|pt|ポイント|(?:千|万|百万|億|兆)?(?:円|件|人|名|社|台|個|回|点|枚|冊|倍|店舗|拠点|部署)|時間|分|秒|日間|週間|か月|ヶ月|カ月|年間|ms|[kKMGT]?B|千|万|億)?$/;
/** "nothing here" marks: they say nothing about the column. */
const DASH_RE = /^[-−–—ー]$/;

// Cells are measured by their VISIBLE text (#395): inline markers (`**`, `` ` ``, `[…](url)` …) are
// not drawn, so they must not widen a column or break numeric detection. Markup-free → unchanged.
export function isNumericCell(cell: string): boolean {
  const t = inlinePlainText(cell).trim();
  return t === "" || DASH_RE.test(t) || NUMERIC_RE.test(t);
}

/** Room a cell needs beside its text (in displayWidth columns, half an em each): an in-row bar beside a number, a
 *  drawn rating larger than its glyph. `bars` = the columns with in-row bars. (ADR-0052) */
const BAR_ROOM = 14;
/** Words after a rating are indented on every line, past the circle: its size and the gap (table-visuals draws them so). */
export const RATED_CIRCLE_EM = 1.3;
export const RATED_GAP_EM = 0.4;
const RATED_INDENT = 2 * (RATED_CIRCLE_EM + RATED_GAP_EM);

/** How wide each line of a cell is, with the room for what is drawn beside it. */
export function lineMeter(rows: string[][], bars: readonly number[] = []): (cell: TableCell) => number[] {
  const rated = hasRatings(rows);
  return (cell) => {
    const room = (cell.r > 0 && bars.includes(cell.c) && (cellNumber(cell.text) !== undefined || cellShares(cell.text)) ? BAR_ROOM : 0);
    const rest = rated && cell.r > 0 ? cellRating(cell.text)?.rest : undefined;
    if (rest) return cellPlainLines(rest).map((l) => displayWidth(l) + RATED_INDENT);
    return cellPlainLines(cell.text).map((l) => displayWidth(l) + room);
  };
}
/** The width of a cell's widest line. */
export const widthMeter = (rows: string[][], bars?: readonly number[]) => {
  const lines = lineMeter(rows, bars);
  return (cell: TableCell): number => Math.max(...lines(cell));
};

export const LABEL_EM = 6; // a cell this short is a label ("情報システム"): broken in two it reads as two items
const ROW_LABEL_EM = 10; // the first column names the rows, so it holds longer names whole
/** Some apps put a gap between digits and Japanese letters, and "3 月" then breaks after the 3. */
const DIGIT_EDGE = /(?<=[!-~])(?=[^ -~])|(?<=[^ -~])(?=[!-~])/g;
const DIGIT_GAP_EM = 0.25;
export const LONG_EM = 14; // a cell longer than this is a sentence, which may take a second line
const PROSE_EM = 8; // the narrowest column a sentence is still easy to read in

/** The cells as table-columns measures them, line by line. `em` of a Latin letter is half a full-width one, like displayWidth. */
export function measuredCells(rows: string[][], bars?: readonly number[]): MeasuredCell[] {
  const drawnRoom = lineMeter(rows, bars);
  return tableGrid(rows, false).at.flatMap((row, r) => row.flatMap((cell, c) => {
    if (!isAnchor(cell, r, c)) return [];
    const texts = cellPlainLines(cell.text), room = drawnRoom(cell).map((w, i) => (w - displayWidth(texts[i])) / 2); // of a bar or a rating
    const whole = isNumericCell(cell.text), label = c === 0 ? ROW_LABEL_EM : LABEL_EM;
    const lines = texts.map((raw, i) => {
      const text = raw.trim();
      const em = displayWidth(text) / 2 + (text.match(DIGIT_EDGE) ?? []).length * DIGIT_GAP_EM + room[i];
      const longest = Math.max(0, ...(text.match(/[\x21-\x7e]+/g) ?? []).map((w) => w.length / 2));
      return { em, word: whole || em <= label ? em : room[i] + Math.max(longest, Math.min(em - room[i], r === 0 ? LABEL_EM : PROSE_EM)) };
    });
    return [{ row: r, col: c, colSpan: cell.colSpan, rowSpan: cell.rowSpan, em: Math.max(...lines.map((l) => l.em)), word: Math.max(...lines.map((l) => l.word)), lines: lines.map((l) => l.em) }];
  }));
}
