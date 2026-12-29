/**
 * typed-lines.ts — a body as people type or paste it ("・売上", "1）集める", "①", a list from Word, 全角の字下げ) → the
 * same lines in the notation the reader knows (`- `, `1. `, `### `). Only the form's body field reads this way; the
 * lines then go through field-text like any other, so there is one reader of the notation (R8), and what stands in a
 * manuscript keeps its meaning.
 *
 * Conservative on purpose: a sign that may be part of the text ("①と②を比べる", "●月●日", "-5%", "1.5倍", "○ / ×" as a
 * rating) stays text, and so does a number that the slide would show as another one (PowerPoint counts from 1).
 * Text already in the notation reads as before. Pure logic (R2).
 */
import { matchListItem, orderedNumbers } from "./list-markers";
import { fenceState } from "./md-separators";
import { measureIndent } from "./paragraph-nesting";
import { textToParagraphs } from "./field-text";

const JP = "\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}";
/** Signs nobody starts a sentence with. The last ones are Word's bullets in its symbol font, as the clipboard has them. */
const PLAIN_SIGN = /^([・･•‣▪▫⁃◦➢❖\uf0b7\uf0a7\uf0d8\uf06c\uf06e\uf075\uf0fc])(?!\1)\s*(?=\S)/u;
/** The same bullets when the clipboard keeps only the letter of the symbol font: "l⇥項目". */
const WORD_LETTER = /^[lnuoØü§]\t\s*(?=\S)/;
/** Signs that also stand for something else ("●月●日", "○社"): with a space, or straight before a word. */
const SHAPE_SIGN = /^([●○■◆])(?!\1)(\s*)(?=\S)/u;
const STANDS_FOR_NUMBER = new RegExp(`^(?:月[末初上中下]|[年月日時分秒円件名社人個台回部%％](?!\\p{sc=Han}))`, "u");
const DASH = new RegExp(`^(?:[-－](?=[${JP}「『（【])|[－–−]\\s+(?=[^\\s\\d]))`, "u");
const HEADING = /^#{1,6}\s+(?=\S)/;
const NUMBERS: readonly RegExp[] = [
  /^([\d０-９]{1,2})[.)．）]\s+(?=\S)/, // "1. " as the notation has it, and its full-width forms
  new RegExp(`^([\\d０-９]{1,2})[.．、](?=[${JP}「『（【])`, "u"), // not "1.5倍", "3.x"
  /^([\d０-９]{1,2})[)）]\s*(?=\S)/,
  /^[(（]([\d０-９]{1,2})[)）]\s*(?=\S)/,
  /^([①-⑳])\s*(?=\S)/u,
];
const CIRCLED = 4;
const valueOf = (n: string) => (/[①-⑳]/u.test(n) ? n.codePointAt(0)! - 0x245f : Number(n.normalize("NFKC")));

/** A line's own indent, with 全角の空白 as the two columns it takes. */
const INDENT = /^[ \t\u3000\u00a0]*/;
const plainIndent = (indent: string) => indent.replace(/\u3000/g, "  ").replace(/\u00a0/g, " ");

interface Line {
  raw: string;
  indent: string;
  rest: string;
  /** What it is once its sign is read; undefined = as it stands. */
  kind?: "bullet" | "number" | "heading";
  text?: string;
  /** "number" only: the number as typed, and which way of writing it. */
  value?: number;
  style?: number;
}

const isShape = (rest: string): string | null => {
  const m = rest.match(SHAPE_SIGN);
  if (!m) return null;
  const text = rest.slice(m[0].length);
  if (text.includes(m[1])) return null; // "●月●日"
  return m[2] !== "" || (new RegExp(`^[${JP}「『（【]`, "u").test(text) && !STANDS_FOR_NUMBER.test(text)) ? m[1] : null;
};

function readLine(raw: string): Line {
  const lead = raw.match(INDENT)![0];
  const rest = raw.slice(lead.length);
  const line: Line = { raw, indent: plainIndent(lead), rest };
  for (const [style, re] of NUMBERS.entries()) {
    const m = rest.match(re);
    if (!m) continue;
    const text = rest.slice(m[0].length);
    if (style === CIRCLED && /[①-⑳]/u.test(text)) break; // "①と②を比べる"
    return { ...line, kind: "number", text, value: valueOf(m[1]), style };
  }
  const item = matchListItem(rest);
  if (item) return { ...line, kind: item.ordered ? undefined : "bullet", text: item.content };
  const heading = lead === "" && rest.match(HEADING);
  if (heading) return { ...line, kind: "heading", text: rest.slice(heading[0].length) };
  const sign = rest.match(PLAIN_SIGN) ?? rest.match(WORD_LETTER) ?? rest.match(DASH);
  return sign && !/^[-－].*[-－]$/.test(rest) ? { ...line, kind: "bullet", text: rest.slice(sign[0].length) } : line;
}

/** ●■◆○: what the lines around say. ■ / ◆ over other text are headings, one after another a list; a lone one is left. */
function readShapes(lines: Line[]): void {
  const rated = lines.some((l) => /^[×✕△◎]/u.test(l.rest));
  for (const sign of ["●", "○", "■", "◆"]) {
    const at = lines.flatMap((l, i) => (!l.kind && isShape(l.rest) === sign ? [i] : []));
    if (at.length === 0 || (sign === "○" && (rated || at.length < 2))) continue;
    const next = (i: number) => lines.slice(i + 1).findIndex((l) => l.rest.trim() !== "") + i + 1;
    const over = (i: number) => next(i) > i && !at.includes(next(i));
    let kind: Line["kind"] = "bullet";
    if (sign === "■" || sign === "◆") {
      if (at.every((i) => over(i) && lines[i].indent === "")) kind = "heading";
      else if (at.length < 2) continue;
    }
    for (const i of at) Object.assign(lines[i], { kind, text: lines[i].rest.replace(SHAPE_SIGN, "") });
  }
}

const isStrictNumber = (l: Line) => !!matchListItem(l.rest)?.ordered;
const written = (l: Line, deeper: boolean): string => {
  const indent = deeper ? `${l.indent}  ` : l.indent;
  if (l.kind === "heading") return `### ${l.text}`;
  if (l.kind === "bullet") return `${indent}- ${l.text}`;
  if (l.kind === "number") return isStrictNumber(l) ? indent + l.rest : `${indent}${l.value}. ${l.text}`;
  // An own indent matters only to a list item; a paragraph keeps its 字下げ.
  return matchListItem(l.rest) ? indent + l.rest : l.raw;
};

/** The numbered lists as typed: line indexes of each 1, 2, 3 … of one style and indent. Bullets and deeper lines may
 *  stand between two numbers. */
function numberRuns(lines: readonly Line[]): number[][] {
  const runs: number[][] = [];
  lines.forEach((l, i) => {
    if (l.kind !== "number") return;
    const run = runs.findLast((r) => lines[r[0]].style === l.style && lines[r[0]].indent === l.indent);
    if (run && l.value === lines[run.at(-1)!].value! + 1) run.push(i);
    else runs.push([i]);
  });
  return runs;
}

/** "1. 集める / ・名簿 / 2. 選ぶ / ・基準": bullets written level with the numbers they stand under belong to them. Only when a
 *  later number goes on counting past them: a list that simply follows a numbered one stays beside it. */
function bulletsUnderNumbers(lines: readonly Line[]): Set<number> {
  const under = new Set<number>();
  for (const run of numberRuns(lines)) {
    const depth = measureIndent(lines[run[0]].indent);
    const level = (from: number): number[] | null => {
      const found: number[] = [];
      for (let i = from + 1; i < lines.length && !run.includes(i); i++) {
        const l = lines[i];
        if (l.rest.trim() === "") continue;
        if (measureIndent(l.indent) >= depth + 2 && found.length === 0) continue;
        if (l.kind !== "bullet") return run.at(-1) === from ? found : null;
        found.push(i);
      }
      return found;
    };
    const parts = run.map(level);
    if (parts.includes(null) || !parts.slice(0, -1).some((p) => p!.length > 0)) continue;
    for (const p of parts) for (const i of p!) under.add(i);
  }
  return under;
}

/** The body text of the form's field → the same text in the notation. */
export function readTypedLines(typed: string): string {
  const raws = typed.replace(/[\v\u0085\u2028\u2029]/g, "\n").split("\n"); // Word / PowerPoint line breaks
  const { inside } = fenceState(raws);
  const lines = raws.map((raw, i): Line => (inside[i] ? { raw, indent: "", rest: raw } : readLine(raw)));
  if (!inside.includes(true)) readShapes(lines);
  // A lone ① is more often a reference than a list; the others start one.
  for (const run of numberRuns(lines)) if (run.length === 1 && lines[run[0]].style === CIRCLED) unread(lines[run[0]]);
  for (;;) {
    const under = bulletsUnderNumbers(lines);
    const out = lines.map((l, i) => written(l, under.has(i)));
    const shown = orderedNumbers(textToParagraphs(out.join("\n")));
    // The slide counts by itself: a list it would number differently keeps the numbers as text.
    const wrong = numberRuns(lines).filter((run) => run.some((i) => !isStrictNumber(lines[i]) && shown[i] !== lines[i].value));
    if (wrong.length === 0) return out.join("\n");
    for (const i of wrong.flat()) unread(lines[i]);
  }
}

function unread(line: Line): void {
  delete line.kind;
}

/** Tab / Shift-Tab on a list line that is not written with `-`: its indent, two columns at a time. null = not a list line. */
export function shiftTypedIndent(text: string, start: number, end: number, outdent: boolean): { text: string; selectionStart: number; selectionEnd: number } | null {
  const from = text.lastIndexOf("\n", start - 1) + 1;
  const stop = text.indexOf("\n", from);
  const line = text.slice(from, stop < 0 ? undefined : stop);
  const read = readTypedLines(text).split("\n")[text.slice(0, from).split("\n").length - 1];
  if (!matchListItem(read.trimStart())) return null;
  const cut = outdent ? line.match(/^(?:\u3000|\t| {1,2})/)?.[0].length ?? 0 : 0;
  const next = outdent ? line.slice(cut) : `  ${line}`;
  const move = (at: number) => Math.max(from, at + (outdent ? -cut : 2));
  return { text: text.slice(0, from) + next + text.slice(from + line.length), selectionStart: move(start), selectionEnd: move(end) };
}

/** Cells copied from Excel (or a Word table): lines of the same number of tab-separated cells, quoted where a cell has
 *  line breaks. null = text. */
export function pastedTable(text: string): string[][] | null {
  if (!text.includes("\t")) return null;
  const rows: string[][] = [[]];
  const cell = /(?:"((?:[^"]|"")*)"|([^\t\n]*))(\t|\n|$)/y;
  const src = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  while (cell.lastIndex <= src.length) {
    const at = cell.lastIndex;
    const m = cell.exec(src);
    if (!m) return null;
    rows.at(-1)!.push((m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]).trim().replace(/\s*\n\s*/g, "<br>"));
    if (m[3] === "" || at > src.length) break;
    if (m[3] === "\n") rows.push([]);
  }
  const cols = rows[0].length;
  if (rows.length < 2 || cols < 2 || rows.some((r) => r.length !== cols)) return null;
  if (rows.every((r) => r[0] === "") || rows.some((r) => r.every((c) => /^:?-+:?$/.test(c)))) return null;
  const listed = src.split("\n").some((l) => { const r = readLine(l); return r.kind !== undefined && !(r.kind === "number" && !/^\S+\t/.test(l)); });
  return listed ? null : rows;
}
