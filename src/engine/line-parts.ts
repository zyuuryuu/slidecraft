/**
 * line-parts.ts — a "名前：内容" line as its two inputs (item-rows: 担当・期限 of a card), and what counts as a short number.
 *
 * A line becomes PARTS: literal, field, literal, field, literal. Joining them gives the line back letter for
 * letter, and an edit replaces one field only, so the writer's own signs (`：` or `: `, `**`) stay. Conservative on
 * purpose: a line that is only a sentence is no pair. Pure logic (R2).
 */

/** Odd positions are the fields. */
export type LineParts = readonly string[];

const BOLD_KEY = /^(\*\*)([^*]+?)(\s*[:：]\s*\*\*\s*|\*\*\s*[:：]\s*)(.*)$/;
const DELIMITED = [
  /^()([^:：。「」*]{1,24}?)(\s*：\s*)(.*)$/,
  /^()([^:：。「」*]{1,30}?)(\s*:(?:\s+|$))(.*)$/, // the space keeps 14:00 and https:// out
  /^()([^—–。*]{1,30}?)(\s+[—–]\s+)(.+)$/,
];
const ARROW = /^()([^→⇒。]{1,40}?)(\s*[→⇒]\s*)([^→⇒]*)$/;

/** The text between `**`, and the marks around it. */
function unbold(text: string): [string, string, string] {
  const m = text.match(/^\*\*([^*]+)\*\*$/);
  return m ? ["**", m[1], "**"] : ["", text, ""];
}

/** "名前：内容" → [ , 名前, ：, 内容, ]. */
export function pairParts(text: string): LineParts | null {
  for (const re of [BOLD_KEY, ...DELIMITED, ARROW]) {
    const m = text.match(re);
    if (!m) continue;
    const [open, value, close] = unbold(m[4]);
    return [m[1], m[2], m[3] + open, value, close];
  }
  return null;
}
export const isArrow = (parts: LineParts): boolean => /[→⇒]/.test(parts[2]);

const DATEISH = /^(?:\d{4}\s*[-/年.]|\d{1,2}\s*月|\d{1,2}\/\d{1,2}|\d{1,2}[:：]\d{2}|[月火水木金土日]曜|(?:今|来|先|翌)(?:週|月|年)|第?\s*\d+\s*(?:四半期|週)|Q[1-4]\b|(?:上|中|下)旬)/;
const isDateish = (s: string): boolean => DATEISH.test(s.trim());
const NUMBER = /^(?:約\s*)?[+＋\-−▲△$¥￥]?\d[\d,.]*\s*[^\s\d（(。、]{0,6}$/;
/** A short number with its unit: `6本`, `4.2 億円`, `**+12%**`. */
export const isNumberish = (s: string): boolean => {
  const [, bare] = unbold(s.trim());
  return NUMBER.test(bare) && !isDateish(bare);
};

/** The line back. An empty field also drops the marks that only wrapped it (`****`, `（）`). */
export function joinParts(parts: LineParts): string {
  const out = [...parts];
  for (let i = 1; i < out.length; i += 2) {
    if (out[i] !== "") continue;
    out[i - 1] = out[i - 1].replace(/(?:\*\*|\s*[（(])$/, "");
    out[i + 1] = out[i + 1].replace(/^(?:\*\*|[)）])/, "");
  }
  return out.join("");
}

export const setPart = (parts: LineParts, field: number, text: string): LineParts => parts.map((p, i) => (i === field * 2 + 1 ? text : p));
