/**
 * layout-block-lines.ts — where a short Japanese text in a layout block breaks, when plain wrapping would cut a word or
 * leave one or two characters on the last line. Called by the text layout (layout-block-flex). Pure (R2).
 */
import { estTextWidth, isCjkCode } from "./draw-target";
import { SLACK, breaksBadly, phraseLines, phrases } from "./phrase-break";

const MAX_FORCED_LINES = 3; // a longer text is left to reflow when it is edited
/** In a column this narrow (characters per line) nearly every wrapped line cuts a word, so the text may take one line more. */
const NARROW_CHARS = 10;
const MAX_NARROW_LINES = 5;
const JAPANESE = /[ぁ-ヺ一-鿿々]/;
/** The last line is one whole word of two characters or more. */
export const endsWithWord = (text: string, lines: readonly string[]) => {
  const last = lines[lines.length - 1].trim();
  return [...last].length > 1 && phrases(text).pop()?.trim() === last;
};
const NUMBER_LABEL = /^\s*[+＋−–±△▲-]?\d[\d.,]*\s?[^\d\s]{0,3}\s*$/;

/** A number with its sign and unit (「+31%」「7.5億円」): it is one word, and an app that opens the PPTX must not wrap it. */
export const isNumberLabel = (text: string): boolean => NUMBER_LABEL.test(text);
/** The last line is a number cut off from the word it belongs to (「写し間違いは月／12件」「数量は／2%減」). */
const strandsNumber = (lines: readonly string[]) =>
  lines.length > 1 && isNumberLabel(lines[lines.length - 1].replace(/[。、]$/, "")) && /[ぁ-ヺー一-鿿々]$/.test(lines[lines.length - 2].trim());
/** The lines cut a word (「第3倉／庫」), leave a number or one or two characters alone. A last line of one whole word
 *  (「先行拠点から／応援」) is fine in a card: a shorter first line would look worse. */
export function readsBadly(text: string, lines: readonly string[]): boolean {
  if (lines.length < 2 || !JAPANESE.test(text)) return false;
  if (strandsNumber(lines)) return true;
  if (!breaksBadly(text, lines)) return false;
  return !endsWithWord(text, lines) || breaksBadly(text.slice(0, text.lastIndexOf(lines[lines.length - 1].trim())), lines.slice(0, -1));
}
const KANJI_PAIR = /[一-鿿々][一-鿿々]/;
/** A line ends inside a compound (「先行／拠点から」). */
const splitsCompound = (lines: readonly string[]) => lines.slice(1).some((l, i) => KANJI_PAIR.test([...lines[i]].pop()! + l[0]));
/** The lines with the last number and the word before it together (「写し間違いは／月12件」). */
function numberWithWord(text: string, maxPt: number, pt: number, count: number): string[] | undefined {
  const units = phrases(text);
  if (units.length < 3) return undefined;
  const tail = units.slice(-2).join("").trim();
  const rest = units.slice(0, -2).join("");
  const lines = [...(phraseLines(rest, maxPt, pt, count - 1, false) ?? []), ...(phraseLines(tail, maxPt, pt, 1, false) ?? [])];
  return lines[lines.length - 1]?.trim() === tail && lines.length > 1 ? lines.map((l) => l.trim()) : undefined;
}
/** The lines with the last word on its own (「先行拠点から／応援」), when no compound is split then. */
function lastWordAlone(text: string, maxPt: number, pt: number, count: number): string[] | undefined {
  const last = phrases(text).pop()!.trim();
  const rest = text.trimEnd().slice(0, -last.length);
  if ([...last].length < 2 || !rest.trim()) return undefined;
  const lines = [...(phraseLines(rest, maxPt, pt, count - 1, false) ?? [])].map((l) => l.trim());
  return lines.length && !splitsCompound([...lines, last]) ? [...lines, last] : undefined;
}
/** Two lines that end before a noun leaning on 「の」 (「テンプレートの／まま仕上がる」). phrase-break keeps the two together, and
 *  should; but where that leaves no two lines that fit, this still beats a word cut in the middle (「ま／ま」). */
function beforeLeaningNoun(text: string, maxPt: number, pt: number): string[] | undefined {
  const fits = (line: string) => estTextWidth(line, pt) <= maxPt * SLACK;
  return [...text.matchAll(/の(?=まま|とき|ため|ほう|こと|もの)/g)].map((m) => [text.slice(0, m.index + 1), text.slice(m.index + 1)]).reverse().find((l) => l.every(fits));
}
/** A short Japanese text whose lines would cut a word (「手配す／る」) or leave one or two characters alone: as many lines
 *  (one more in a narrow column), ended between words (phrase-break). undefined = the wrapped lines read well, or no such lines fit. */
export function wholeWords(text: string, wrapped: readonly string[], maxPt: number, pt: number): string[] | undefined {
  const narrow = maxPt < NARROW_CHARS * pt;
  if (wrapped.length > (narrow ? MAX_NARROW_LINES : MAX_FORCED_LINES) || !readsBadly(text, wrapped)) return undefined;
  const whole = (count: number) => {
    const l = phraseLines(text, maxPt, pt, count, false)?.map((x) => x.trim());
    return l && strandsNumber(l) ? numberWithWord(text, maxPt, pt, count) ?? l : l;
  };
  const more = narrow && wrapped.length < MAX_NARROW_LINES ? wrapped.length + 1 : wrapped.length;
  const longer = () => { const l = whole(more); return l?.every((o) => [...o].length > 1) ? l : undefined; };
  const found = whole(wrapped.length);
  const lines = found && splitsCompound(found) ? lastWordAlone(text, maxPt, pt, wrapped.length) ?? found : found ?? (wrapped.length === 2 ? beforeLeaningNoun(text, maxPt, pt) : undefined) ?? longer();
  return lines && lines.length > 1 && lines.every(Boolean) ? lines : undefined;
}

const LAST_LINE_MIN = 3; // characters
const LAST_LINE_GIVE = 0.15; // the most a line gives up for that

/** For a text `wholeWords` leaves alone: how much narrower (pt) the lines are to break so that the last one is not left
 *  with one or two characters. PowerPoint still wraps it, so an edited text reflows. */
export function spareForLastLine(lines: readonly string[], maxPt: number, pt: number, wrap: (narrower: number) => string[]): number {
  const short = (l: readonly string[]) => [...l[l.length - 1]].length < LAST_LINE_MIN;
  if (lines.length < 2 || !short(lines) || !isCjkCode(lines[lines.length - 1].charCodeAt(0))) return 0;
  for (let less = pt / 2; less <= maxPt * LAST_LINE_GIVE; less += pt / 2) {
    const next = wrap(less);
    if (next.length > lines.length) return 0;
    if (!short(next)) return less;
  }
  return 0;
}
