/**
 * table-phrases.ts — where a wrapped Japanese line of a table cell breaks: between phrases, not inside a word ("値／引き").
 * The breaks are written out as `<br>`, so the export and the preview (both draw table-visuals' text) and PowerPoint end up
 * with the same number of lines, and what is drawn over the cells stays beside its row. The rule itself is phrase-break's,
 * the one titles and body text use. The Markdown is not touched. Pure (R2).
 */
import { wrapToWidth } from "./draw-target";
import { inlinePlainText } from "./md-inline";
import { breaksBadly, phraseLines } from "./phrase-break";

const BREAK = /<br\s*\/?>/i;
const JAPANESE = /[ぁ-ヺ一-鿿]/;
const TIGHT = 0.95; // a line this close to the full width may wrap in another font: a cell must break well at both widths
const MAX_LINES = 3; // longer text is left to the application, as in body text
const BOLD = /^\*\*([^*]+)\*\*$/;

/** `cell` with `<br>` at phrase boundaries where a line wraps in `widthPt` at `pt`, in at most `room` lines in all.
 *  `always`: also where the estimate happens to break well (another font may not). */
export function phrasedCell(cell: string, widthPt: number, pt: number, room: number, always: boolean): string {
  if (!JAPANESE.test(cell) || cell.includes("`") || widthPt <= pt) return cell;
  const parts = cell.split(BREAK).map((raw) => {
    const bold = BOLD.exec(raw.trim())?.[1];
    const text = bold ?? raw.trim();
    const wrapped = wrapToWidth(text, widthPt * TIGHT, pt);
    return { raw, bold, text, wrapped, plain: inlinePlainText(text) === text };
  });
  let spare = room - parts.reduce((n, p) => n + p.wrapped.length, 0);
  let changed = false;
  const out = parts.flatMap(({ raw, bold, text, wrapped, plain }) => {
    const n = wrapped.length;
    if (!plain || n < 2 || n > MAX_LINES || !(always || breaksBadly(text, wrapped) || breaksBadly(text, wrapToWidth(text, widthPt, pt)))) return [raw];
    const lines = phraseLines(text, widthPt * TIGHT, pt, n + (spare > 0 ? 1 : 0), false);
    if (!lines) return [raw];
    spare -= Math.max(0, lines.length - n);
    changed = true;
    return lines.map((l) => (bold ? `**${l.trim()}**` : l.trim()));
  });
  return changed ? out.join("<br>") : cell;
}
