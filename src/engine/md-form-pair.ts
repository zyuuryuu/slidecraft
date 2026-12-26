/**
 * md-form-pair.ts — "A：B" in free-form Markdown (prototype): is one line a name and its content, a date and a
 * plan, a before and an after? Conservative on purpose — a line that is only a sentence stays a sentence.
 * Pure logic (R2).
 */

/** Offsets into the text that was matched. */
export interface Pair { key: [number, number]; value: [number, number]; arrow: boolean }

const BOLD_LEAD = /^\*\*([^*]+?)(\s*[:：])?\*\*(\s*[:：]\s*|\s+[—–-]\s+|\s+)?(\S.*)$/;
const DELIMITED = [
  /^([^:：。「」*]{1,24}?)(\s*：\s*)(\S.*)$/,
  /^([^:：。「」*]{1,30}?)(\s*:\s+)(\S.*)$/, // the space keeps 14:00 and https:// out
  /^([^—–。*]{1,30}?)(\s+[—–]\s+)(\S.*)$/,
];
const ARROW = /^([^→⇒。]{1,40}?)(\s*[→⇒]\s*)([^→⇒\s][^→⇒]*)$/;

export function matchPair(text: string): Pair | null {
  const at = (v: string): [number, number] => unwrapBold(text, [text.length - v.length, text.length]);
  const b = text.match(BOLD_LEAD);
  if (b) return b[2] || b[3] ? { key: [2, 2 + b[1].length], value: at(b[4]), arrow: false } : null;
  for (const re of DELIMITED) {
    const m = text.match(re);
    if (m) return { key: [0, m[1].length], value: at(m[3]), arrow: false };
  }
  const a = text.match(ARROW);
  return a ? { key: [0, a[1].length], value: at(a[3]), arrow: true } : null;
}

/** `**4.2 億円**` → the range inside the markers, so the input shows the words only. */
export function unwrapBold(text: string, [s, e]: [number, number]): [number, number] {
  return /^\*\*[^*]+\*\*$/.test(text.slice(s, e)) ? [s + 2, e - 2] : [s, e];
}

/** Characters that would move the boundary between the two halves. */
export const breaksKey = (key: string): boolean => /[:：*→⇒—–]/.test(key);

const DATEISH = /^(?:\d{4}\s*[-/年.]|\d{1,2}\s*月|\d{1,2}\/\d{1,2}|\d{1,2}[:：]\d{2}|[月火水木金土日]曜|(?:今|来|先|翌)(?:週|月|年)|第?\s*\d+\s*(?:四半期|週)|Q[1-4]\b|(?:上|中|下)旬)/;
export const isDateish = (s: string): boolean => DATEISH.test(s.trim());

const NUMBER = /^(?:約\s*)?[+＋\-−▲△$¥￥]?\d[\d,.]*\s*[^\s\d（(。、]{0,6}$/;
/** A short number with its unit: `6本`, `4.2 億円`, `+12%`. */
export const isNumberish = (s: string): boolean => NUMBER.test(s.trim()) && !isDateish(s);

/** `4.2億円（前年比 +12%）` → the number and the note in the brackets (offsets into `text`). */
export function matchNoted(text: string): { value: [number, number]; note?: [number, number] } | null {
  const m = text.match(/^(.+?)(\s*[（(])([^（()）]+)[)）]$/);
  if (m && isNumberish(m[1])) return { value: [0, m[1].length], note: [m[1].length + m[2].length, text.length - 1] };
  return isNumberish(text) ? { value: [0, text.length] } : null;
}
