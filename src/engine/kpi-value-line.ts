/**
 * kpi-value-line.ts — #1184: which line of a KPI item is its number. The one judgment for what is drawn (group-binding) and
 * what the form shows (group-form), R8.
 *
 * The number is the first line under the name. One blank line above it is ordinary Markdown spacing, but a blank line is also
 * how a KPI without a number is written ("### name", blank, note), so a line under exactly one blank line is the number only
 * if it looks like one. Two blank lines always mean "no number": the form writes that over a note that looks like one.
 * Pure (R2).
 */
import type { Paragraph } from "./slide-schema";
import { isBlankParagraphs } from "./placeholder-binding";

const isBlank = (p: Paragraph | undefined) => !!p && isBlankParagraphs([p]);
const MAX_NUMBER_CHARS = 16;
/** Starts with a figure, after marks and currency signs or a short word like 約 ("+12%", "¥1,200", "約 3 倍"). */
const STARTS_WITH_NUMBER = /^(?:約|第|計|最大|最小|US)?[^\p{L}\p{N}]*\p{Nd}/u;

export function looksLikeNumber(p: Paragraph): boolean {
  const written = p.segments.filter((s) => s.text.trim() !== "");
  if (written.every((s) => s.bold)) return true; // `**過去最高**`: a line set apart by its author
  const text = written.map((s) => s.text).join("").trim();
  return [...text].length <= MAX_NUMBER_CHARS && !text.endsWith("。") && STARTS_WITH_NUMBER.test(text);
}

/** Index of the number in an item's paragraphs without its name. A blank paragraph at that index = the item has no number. */
export function kpiValueIndex(paragraphs: readonly Paragraph[]): number {
  const under = paragraphs[1];
  return isBlank(paragraphs[0]) && under && !isBlank(under) && looksLikeNumber(under) ? 1 : 0;
}
