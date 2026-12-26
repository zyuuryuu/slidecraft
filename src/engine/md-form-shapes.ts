/**
 * md-form-shapes.ts — reads the SHAPE of a slide's body from free-form Markdown and lays out the fields that
 * fit it (prototype). Two sources of shape, in this order:
 *   1. declared — `<!-- kpi -->`, `<!-- step -->` … say it outright;
 *   2. detected — repetition: headings that each carry text, "名前：内容" lines, numbered items, `[ ]` lines,
 *      items that all carry the same named rows (担当 / 期限 → those names become the labels).
 * A block becomes split fields only when EVERY item fits the shape; otherwise it stays one field, with all of
 * its text visible. Pure logic (R2).
 */
import type { MdLine } from "./md-form-lines";
import type { MdBlock, MdField, MdItem, MdShape } from "./md-form-types";
import { absentField, bulletsField, cellFields, checkFields, fenceField, lineField, ownText, textField, wholeLine, word } from "./md-form-fields";
import { breaksKey, isDateish, isNumberish, matchNoted, matchPair, type Pair } from "./md-form-pair";

const isHeading = (l: MdLine) => l.kind === "h1" || l.kind === "h2" || l.kind === "h3";
const filled = (lines: readonly MdLine[]) => lines.filter((l) => l.kind !== "blank");
const trim = (lines: readonly MdLine[]): MdLine[] => {
  const a = lines.findIndex((l) => l.kind !== "blank");
  return a < 0 ? [] : lines.slice(a, lines.findLastIndex((l) => l.kind !== "blank") + 1);
};
const isFlat = (lines: readonly MdLine[]) => lines.every((l) => ["li", "text", "quote", "blank"].includes(l.kind));
const isList = (lines: readonly MdLine[]) => filled(lines).length > 0 && filled(lines).every((l) => l.kind === "li");
const last = <T>(a: readonly T[]): T => a[a.length - 1];

const SEP_SHAPE: Record<string, MdShape> = { kpi: "kpi", step: "steps", card: "cards", col: "cards", compare: "compare", beforeAfter: "compare" };
const STEP_HEAD = /^(?:手順|ステップ|step|phase|フェーズ|第)\s*[\d０-９一二三四五]+|^(?:\d+|[①-⑨])\s*[.)．、\s]/i;
const TWO_SIDES = [/案|プラン|plan|option/i, /メリット|デメリット|利点|欠点|長所|短所|pros|cons/i, /before|after|現状|課題|今後|目標|あるべき|導入[前後]|以前|以後/i];

/** The body of one slide (title, field rows and directives already taken out) → blocks, in source order. */
export function bodyBlocks(src: string, runs: readonly (readonly MdLine[])[]): MdBlock[] {
  const out: MdBlock[] = [];
  const id = () => `b${out.length}`;
  for (const run of runs) {
    const cuts = run.flatMap((l, i) => (l.kind === "sep" ? [i] : []));
    if (cuts.length > 0) {
      freeBlocks(src, run.slice(0, cuts[0]), out, id);
      const parts = cuts.map((c, k) => section(run.slice(c + 1, cuts[k + 1]), run[c]));
      const type = run[cuts[0]].sep!.type;
      pushRecords(src, parts, SEP_SHAPE[type], out, id);
      continue;
    }
    freeBlocks(src, run, out, id);
  }
  return out;
}

/** Lines without separators: repeated headings are read as units, or as sections of their own. */
function freeBlocks(src: string, run: readonly MdLine[], out: MdBlock[], id: () => string): void {
  const heads = run.flatMap((l, i) => (isHeading(l) ? [i] : []));
  if (heads.length === 0) { plainBlocks(src, run, out, id); return; }
  plainBlocks(src, run.slice(0, heads[0]), out, id);
  const parts = heads.map((h, k) => section(run.slice(h, heads[k + 1])));
  const shape = detectedShape(parts);
  if (shape) { pushRecords(src, parts, shape, out, id); return; }
  for (const p of parts) {
    const b = id();
    out.push({ type: "heading", id: b, field: lineField(src, b, word("heading"), p.head!, ownText(p.head!)) });
    plainBlocks(src, p.body, out, id);
  }
}

/** One repeated unit: its (optional) separator line, heading and body. */
interface Part { sep?: MdLine; head?: MdLine; body: MdLine[]; all: MdLine[] }

function section(lines: readonly MdLine[], sep?: MdLine): Part {
  const all = trim(lines);
  const head = all[0] && isHeading(all[0]) ? all[0] : undefined;
  return { sep, head, body: trim(head ? all.slice(1) : all), all };
}

/** Undeclared headings: a repeated unit only when each body is one plain piece of the same sort. */
function detectedShape(parts: readonly Part[]): MdShape | null {
  if (parts.length < 2 || parts.some((p) => p.body.length === 0 || !isFlat(p.body))) return null;
  if (commonRows(parts)) return "records";
  const first = (p: Part) => filled(p.body)[0];
  if (parts.every((p) => isNumberish(first(p).text.replace(/\*\*/g, "")) && filled(p.body).length <= 3)) return "kpi";
  const lists = parts.filter((p) => isList(p.body)).length;
  const texts = parts.filter((p) => filled(p.body).every((l) => l.kind === "text")).length;
  if (lists !== parts.length && texts !== parts.length) return null; // sections of different sorts
  if (parts.some((p) => listShape(filled(p.body)) !== null)) return null; // a list inside deserves its own fields
  const names = parts.map((p) => p.head!.text);
  if (parts.length === 2 && TWO_SIDES.some((re) => names.every((n) => re.test(n)))) return "compare";
  return names.every((n) => STEP_HEAD.test(n)) ? "steps" : "cards";
}

function pushRecords(src: string, parts: readonly Part[], shape: MdShape, out: MdBlock[], nextId: () => string): void {
  const id = nextId();
  const rows = shape === "kpi" ? null : commonRows(parts);
  const items = parts.map((p, k): MdItem => {
    const at = p.sep ? p.sep.end : p.all[0].start;
    const start = p.all[0]?.start ?? at;
    const end = p.all.length > 0 ? last(p.all).end : at;
    const fid = `${id}.${k}`;
    const head = p.head
      ? lineField(src, `${fid}.h`, word(shape === "kpi" ? "name" : "heading"), p.head, ownText(p.head))
      : absentField(`${fid}.h`, word(shape === "kpi" ? "name" : "heading"), at, "\n### ", "", ["h3"]);
    const body = shape === "kpi" ? kpiFields(src, fid, p, end) : rows ? rowFields(src, fid, p.body, rows, end) : [contentField(src, fid, p.body, end)];
    return { start, end, fields: [head, ...body], ...(p.sep?.sep?.current ? { current: true } : {}) };
  });
  const lines = parts.flatMap((p) => (p.sep ? [p.sep, ...p.all] : p.all));
  out.push({ type: "items", id, shape: rows ? "records" : shape, items, ordered: false, gap: itemGap(parts), raw: textField(src, `${id}.raw`, word("whole"), lines, false, ["h3"]) });
}

/** What stands between two items (a new item copies it). */
function itemGap(parts: readonly Part[]): string {
  const sep = parts[parts.length - 1].sep?.sep;
  return sep ? `\n\n<!-- ${sep.type === "beforeAfter" ? "after" : sep.type} -->\n` : "\n\n";
}

function kpiFields(src: string, id: string, p: Part, end: number): MdField[] {
  const [value, ...rest] = filled(p.body);
  const absentExtra = (at: number) => absentField(`${id}.n`, word("extra"), at, "\n", "", ["text"]);
  if (!value) return [absentField(`${id}.v`, word("value"), end, "\n", "", ["text"])];
  if (!isFlat(p.body)) return [contentField(src, id, p.body, end)];
  const v = lineField(src, `${id}.v`, word("value"), value, ownText(value));
  if (rest.length === 0) return [v, absentExtra(value.end)];
  if (rest.length === 1) return [v, lineField(src, `${id}.n`, word("extra"), rest[0], ownText(rest[0]), { drop: [value.end, rest[0].end] })];
  const block = p.body.slice(p.body.indexOf(rest[0]));
  return [v, isList(block) ? bulletsField(src, `${id}.n`, word("extra"), block, [value.end, end]) : textField(src, `${id}.n`, word("extra"), block, true)];
}

function contentField(src: string, id: string, body: readonly MdLine[], end: number): MdField {
  if (body.length === 0) return absentField(`${id}.c`, word("content"), end, "\n", "", ["li"], "bullets");
  if (isList(body)) return bulletsField(src, `${id}.c`, word("content"), body, [Math.max(0, body[0].start - 1), end]);
  return textField(src, `${id}.c`, word("content"), body, true);
}

// ── Items that all carry the same named rows: the names become the labels ──

const pairOf = (l: MdLine): Pair | null => (l.kind === "li" || l.kind === "text" ? matchPair(l.text) : null);
const keyOf = (l: MdLine, p: Pair) => l.text.slice(...p.key).trim();

function commonRows(parts: readonly { body: MdLine[] }[]): string[] | null {
  if (parts.length < 2) return null;
  const count = new Map<string, number>();
  for (const { body } of parts) {
    const keys = new Set<string>();
    for (const l of filled(body)) {
      const p = pairOf(l);
      if (!p || p.arrow || keys.has(keyOf(l, p))) return null;
      keys.add(keyOf(l, p));
    }
    for (const k of keys) count.set(k, (count.get(k) ?? 0) + 1);
  }
  const names = [...count.keys()];
  return names.length >= 1 && names.length <= 8 && [...count.values()].every((n) => n >= 2 && n * 2 >= parts.length) ? names : null;
}

function rowFields(src: string, id: string, body: readonly MdLine[], names: readonly string[], end: number): MdField[] {
  const lines = filled(body);
  return names.map((name, n) => {
    const line = lines.find((l) => { const p = pairOf(l); return p && keyOf(l, p) === name; });
    if (line) {
      const [s, e] = pairOf(line)!.value;
      return lineField(src, `${id}.r${n}`, { text: name }, line, [line.body + s, line.body + e], { drop: wholeLine(src, line) });
    }
    // Written the way the item's own rows are (marker, indent), or as a plain list item.
    const near = lines[lines.length - 1];
    const lead = near ? src.slice(near.start, near.body) : "- ";
    return absentField(`${id}.r${n}`, { text: name }, end, `\n${lead}${name}：`, "", ["li", "text"]);
  });
}

// ── Blocks without headings ──

function plainBlocks(src: string, input: readonly MdLine[], out: MdBlock[], id: () => string): void {
  const lines = trim(input);
  for (let i = 0; i < lines.length; ) {
    const l = lines[i];
    let j = i + 1;
    if (l.kind === "blank") { i++; continue; }
    if (l.kind === "fence") {
      while (j < lines.length && lines[j].kind === "code") j++;
      const b = id();
      out.push({ type: "field", id: b, field: fenceField(src, b, l, lines.slice(i + 1, j)) });
      i = j + 1;
      continue;
    }
    if (l.kind === "row" && lines[i + 1]?.kind === "rowsep") {
      j = i + 2;
      while (j < lines.length && lines[j].kind === "row") j++;
      const b = id();
      const rows = [l, ...lines.slice(i + 2, j)].map((r, n) => cellFields(`${b}.${n}`, r));
      out.push({ type: "table", id: b, rows });
      i = j;
      continue;
    }
    const list = l.kind === "li";
    while (j < lines.length && lines[j].kind !== "fence" && !(lines[j].kind === "row" && lines[j + 1]?.kind === "rowsep")
      && (lines[j].kind === "blank" || (lines[j].kind === "li") === list)) j++;
    const run = trim(lines.slice(i, j));
    const b = id();
    const items = list ? listItems(src, b, run) : pairLines(src, b, run);
    out.push(items ?? { type: "field", id: b, field: list
      ? bulletsField(src, b, word("bullets"), run, [run[0].start, last(run).end])
      : textField(src, b, word("text"), run, true) });
    i = j;
  }
}

/** What a flat list / run of lines is, or null when it is only a list. */
function listShape(lines: readonly MdLine[]): MdShape | null {
  if (lines.every((l) => l.kind === "li" && /^\[[ xX]\]\s+\S/.test(l.text))) return "checks";
  if (lines.length < 2) return null;
  const ordered = lines.every((l) => l.kind === "li" && l.ordered);
  const pairs = lines.map(pairOf);
  if (pairs.every((p) => p !== null) && new Set(pairs.map((p) => p.arrow)).size === 1) {
    if (pairs[0].arrow) return "change";
    if (ordered) return "steps";
    if (lines.every((l, i) => isDateish(keyOf(l, pairs[i]!)))) return "schedule";
    return lines.every((l, i) => matchNoted(l.text.slice(...pairs[i]!.value))) ? "values" : "pairs";
  }
  return ordered ? "steps" : null;
}

const PAIR_WORDS: Partial<Record<MdShape, [Parameters<typeof word>[0], Parameters<typeof word>[0]]>> = {
  steps: ["heading", "content"], schedule: ["day", "plan"], change: ["before", "after"], values: ["name", "value"], pairs: ["name", "content"],
};

/** One line → its fields under `shape`. */
function lineItem(src: string, id: string, line: MdLine, shape: MdShape): MdItem {
  const item = (fields: MdField[]): MdItem => ({ start: line.start, end: line.end, fields });
  if (shape === "checks") return item(checkFields(src, id, line));
  const p = pairOf(line);
  if (!p) return item([lineField(src, `${id}.h`, word("content"), line, ownText(line))]);
  const [k, v] = PAIR_WORDS[shape]!;
  const abs = ([s, e]: [number, number]): [number, number] => [line.body + s, line.body + e];
  const key = lineField(src, `${id}.k`, word(k), line, abs(p.key), { accept: (x) => !breaksKey(x) });
  const noted = shape === "values" ? matchNoted(line.text.slice(...p.value)) : null;
  if (!noted) return item([key, lineField(src, `${id}.v`, word(v), line, abs(p.value))]);
  const within = ([s, e]: [number, number]) => abs([p.value[0] + s, p.value[0] + e]);
  const value = within(noted.value);
  const noBrackets = (x: string) => !/[（()）]/.test(x);
  const note = noted.note
    ? lineField(src, `${id}.n`, word("extra"), line, within(noted.note), { accept: noBrackets, drop: [value[1], within(noted.note)[1] + 1] })
    : { ...absentField(`${id}.n`, word("extra"), value[1], "（", "）", [line.kind]) };
  return item([key, lineField(src, `${id}.v`, word(v), line, value, { accept: noBrackets }), note]);
}

function lineBlock(src: string, id: string, run: readonly MdLine[], shape: MdShape): MdBlock {
  const lines = filled(run);
  // An ordered list where only some lines have a bold lead still reads as steps, one field each.
  const split = lines.every((l) => pairOf(l) !== null);
  const items = lines.map((l, k) => shape === "steps" && !split
    ? { start: l.start, end: l.end, fields: [lineField(src, `${id}.${k}.h`, word("content"), l, ownText(l))] }
    : lineItem(src, `${id}.${k}`, l, shape));
  return { type: "items", id, shape, items, ordered: lines.every((l) => !!l.ordered), gap: "\n", raw: textField(src, `${id}.raw`, word("whole"), run, false) };
}

function pairLines(src: string, id: string, run: readonly MdLine[]): MdBlock | null {
  const lines = filled(run);
  const shape = lines.every((l) => l.kind === "text") ? listShape(lines) : null;
  return shape && shape !== "change" ? lineBlock(src, id, run, shape) : null;
}

function listItems(src: string, id: string, run: readonly MdLine[]): MdBlock | null {
  const lines = filled(run);
  const base = lines[0].indent;
  const tops = run.flatMap((l, i) => (l.kind === "li" && l.indent <= base ? [i] : []));
  if (tops.length === lines.length) {
    const shape = listShape(lines);
    return shape ? lineBlock(src, id, run, shape) : null;
  }
  const parts = tops.map((t, k) => ({ head: run[t], body: trim(run.slice(t + 1, tops[k + 1])) }));
  if (parts.length < 2 || parts.filter((p) => p.body.length > 0).length * 2 < parts.length) return null;
  const ordered = parts.every((p) => !!p.head.ordered);
  const rows = commonRows(parts);
  const items = parts.map((p, k): MdItem => {
    const end = p.body.length > 0 ? last(p.body).end : p.head.end;
    const fid = `${id}.${k}`;
    const head = lineField(src, `${fid}.h`, word("heading"), p.head, ownText(p.head));
    const child = " ".repeat(p.head.indent + 2);
    const content = p.body.length === 0
      ? absentField(`${fid}.c`, word("content"), end, `\n${child}- `, "", ["li"])
      : contentField(src, fid, p.body, end);
    return { start: p.head.start, end, fields: [head, ...(rows && p.body.length > 0 ? rowFields(src, fid, p.body, rows, end) : [content])] };
  });
  return { type: "items", id, shape: rows ? "records" : ordered ? "steps" : "cards", items, ordered, gap: "\n", raw: textField(src, `${id}.raw`, word("whole"), run, false) };
}
