/**
 * line-parts.ts — one line of body text as the few inputs it is really made of: "売上：4.2億円（前年比 +12%）" →
 * name / value / note, "9/15：中間レビュー" → day / plan, "紙で回覧 → 画面で承認" → before / after, "[ ] 資料" → task.
 *
 * A line becomes PARTS: literal, field, literal, field, …, literal. Joining them gives the line back letter for
 * letter, and an edit replaces one field only, so the writer's own signs (`：` or `: `, `**`) stay. Conservative on
 * purpose: a line that is only a sentence is no pair. Pure logic (R2).
 */

/** Odd positions are the fields. */
export type LineParts = readonly string[];
export type LineShape = "pairs" | "values" | "schedule" | "change" | "checks" | "step";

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

/** "売上：4.2億円（前年比 +12%）" → name / value / note. A line without a note offers one in full-width brackets. */
function valueParts(pair: LineParts): LineParts | null {
  const [lead, key, mid, value, close] = pair;
  const noted = close === "" ? value.match(/^(.+?)(\s*[（(])([^（()）]+)([)）])$/) : null;
  const [open, bare, shut] = noted ? unbold(noted[1]) : ["", value, close];
  if (bare !== "" && !isNumberish(bare)) return null;
  return [lead, key, mid + open, bare, shut + (noted ? noted[2] : "（"), noted ? noted[3] : "", noted ? noted[4] : "）"];
}

const CHECK = /^(\[)([ xX])(\]\s*)(.*)$/;
const checkParts = (text: string): LineParts | null => {
  const m = text.match(CHECK);
  return m && (m[4] === "" || /\s$/.test(m[3])) ? [m[1], m[2], m[3], m[4], ""] : null;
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

/** Nothing written in any input (a check mark alone is nothing). */
export const isEmptyParts = (parts: LineParts): boolean => parts.every((p, i) => i % 2 === 0 || p.trim() === "" || (i === 1 && parts[0] === "["));

export const setPart = (parts: LineParts, field: number, text: string): LineParts => parts.map((p, i) => (i === field * 2 + 1 ? text : p));

/** The parts of a new line written like this one. */
export const emptyParts = (parts: LineParts): LineParts => parts.map((p, i) => (i % 2 === 0 ? p : parts[0] === "[" && i === 1 ? " " : ""));

export interface LinesRead { shape: LineShape; parts: LineParts[] }

/** What these lines are together, or null when they are only lines. EVERY line has to fit; a line whose content was
 *  emptied ("売上：") still does while most are complete. */
export function readLineShape(texts: readonly string[], ordered: boolean): LinesRead | null {
  const all = (read: (t: string) => LineParts | null): LineParts[] | null => {
    const parts = texts.map(read);
    const full = parts.filter((p) => p !== null && p[3].trim() !== "").length;
    return parts.every((p) => p !== null) && full * 2 > texts.length ? parts : null;
  };
  const checks = all(checkParts);
  if (checks) return { shape: "checks", parts: checks };
  if (texts.length < 2) return null;
  const pairs = all(pairParts);
  if (pairs && pairs.every(isArrow)) return { shape: "change", parts: pairs };
  if (pairs && !pairs.some(isArrow)) {
    if (ordered) return { shape: "step", parts: pairs };
    if (pairs.every((p) => isDateish(p[1]))) return { shape: "schedule", parts: pairs };
    const values = pairs.map(valueParts);
    return values.every((v) => v !== null) ? { shape: "values", parts: values } : { shape: "pairs", parts: pairs };
  }
  return ordered ? { shape: "step", parts: texts.map(unbold) } : null;
}
