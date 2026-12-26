/**
 * md-form-fields.ts — builds the auto-generated form's fields (prototype). Every field is a RANGE of the
 * source plus the rule for writing a new value into that range; nothing else in the manuscript is rewritten.
 * Pure logic (R2).
 */
import type { LineKind, MdLine } from "./md-form-lines";
import type { MdField, MdLabel, MdLabelKey } from "./md-form-types";
import { matchListItem } from "./list-markers";
import { unwrapBold } from "./md-form-pair";

export const word = (key: MdLabelKey): MdLabel => ({ key });
export const PLAIN: readonly LineKind[] = ["text", "li", "blank"];
const kindsOf = (lines: readonly MdLine[]): LineKind[] => [...new Set(lines.map((l) => l.kind))];

/** Part of one line. `drop` = the range removed when the value is cleared (absent → it cannot be cleared). */
export function lineField(
  src: string, id: string, label: MdLabel, line: MdLine, range: [number, number],
  opts: { drop?: [number, number]; accept?: (v: string) => boolean } = {},
): MdField {
  const [start, end] = range;
  return {
    id, label, kind: "line", value: src.slice(start, end), allow: opts.drop ? [line.kind, "blank"] : [line.kind],
    splice: (v) => {
      if (/[\r\n]/.test(v) || (opts.accept && !opts.accept(v))) return null;
      if (v.trim() !== "") return { start, end, text: v };
      return opts.drop ? { start: opts.drop[0], end: opts.drop[1], text: "" } : null;
    },
  };
}

/** The line's own text, without the `**` around a wholly bold line. */
export function ownText(line: MdLine): [number, number] {
  const [s, e] = unwrapBold(line.text, [0, line.text.length]);
  return [line.body + s, line.body + e];
}

/** The line with the line break before it — what goes away when an optional line is cleared. */
export const wholeLine = (src: string, line: MdLine): [number, number] =>
  line.start === 0 ? [0, Math.min(src.length, line.end + 1)] : [line.start - 1, line.end];

/** A field the manuscript does not have: typing inserts `before + value + after` at `at`. */
export function absentField(id: string, label: MdLabel, at: number, before: string, after: string, allow: LineKind[], kind: "line" | "bullets" = "line"): MdField {
  return {
    id, label, kind, value: "", absent: true, allow: [...allow, "blank"],
    splice: (v) => {
      if (v.trim() === "") return { start: at, end: at, text: "" };
      if (kind === "line") return /[\r\n]/.test(v) ? null : { start: at, end: at, text: before + v + after };
      const lines = v.split("\n").filter((l) => l.trim() !== "");
      return { start: at, end: at, text: before + lines.map((l) => `- ${l.trim()}`).join("\n") + after };
    },
  };
}

/** Consecutive lines written as they are. */
export function textField(src: string, id: string, label: MdLabel, lines: readonly MdLine[], clearable: boolean, extra: readonly LineKind[] = []): MdField {
  const start = lines[0].start;
  const end = lines[lines.length - 1].end;
  return {
    id, label, kind: "text", value: src.slice(start, end), allow: [...PLAIN, ...extra, ...kindsOf(lines)],
    splice: (v) => (v.trim() !== "" ? { start, end, text: v } : clearable ? { start, end, text: "" } : null),
  };
}

/** List lines shown one item per line, without their markers (children keep two spaces per level). An
 *  untouched line is written back from the source, so `*`, odd indents and trailing spaces survive. */
export function bulletsField(src: string, id: string, label: MdLabel, lines: readonly MdLine[], drop: [number, number]): MdField {
  const start = lines[0].start;
  const end = lines[lines.length - 1].end;
  const base = Math.min(...lines.filter((l) => l.kind === "li").map((l) => l.indent));
  const shown = lines.map((l) => (l.kind === "li" ? " ".repeat(l.indent - base) + l.text : ""));
  const sources = lines.map((l) => src.slice(l.start, l.end));
  return {
    id, label, kind: "bullets", value: shown.join("\n"), allow: ["li", "blank"],
    splice: (v) => {
      const next = v.replace(/\s+$/, "").split("\n");
      if (next.length === 1 && next[0] === "") return { start: drop[0], end: drop[1], text: "" };
      let head = 0;
      while (head < next.length && head < shown.length && next[head] === shown[head]) head++;
      let tail = 0;
      while (tail < next.length - head && tail < shown.length - head && next[next.length - 1 - tail] === shown[shown.length - 1 - tail]) tail++;
      const out = next.map((line, i) => {
        if (i < head) return sources[i];
        if (i >= next.length - tail) return sources[shown.length - (next.length - i)];
        // The marker comes from the line that stood here, else from the nearest item above.
        const near = lines.slice(0, Math.min(i, shown.length - 1) + 1).reverse().find((l) => l.kind === "li") ?? lines.find((l) => l.kind === "li")!;
        return line.trim() === "" ? "" : bulletLine(src, near, base, line, i < shown.length ? 0 : i - shown.length + 1);
      });
      return { start, end, text: out.join("\n") };
    },
  };
}

function bulletLine(src: string, near: MdLine, base: number, line: string, further: number): string {
  const marker = src.slice(near.start, near.body).trim();
  const n = marker.match(/^(\d+)([.)])$/);
  const text = line.trim();
  const typed = matchListItem(text); // someone who knows Markdown may type `- ` themselves
  const indent = " ".repeat(base + (line.length - line.trimStart().length));
  return `${indent}${n ? `${Number(n[1]) + further}${n[2]}` : marker} ${typed ? typed.content : text}`;
}

/** The inside of a ``` fence, verbatim. */
export function fenceField(src: string, id: string, open: MdLine, inner: readonly MdLine[]): MdField {
  const label = open.lang === "layout" ? word("layoutBlock") : /^(?:diagram|mermaid)/.test(open.lang ?? "") ? word("figure") : word("code");
  const empty = inner.length === 0;
  const start = empty ? Math.min(open.end + 1, src.length) : inner[0].start;
  const end = empty ? start : inner[inner.length - 1].end;
  return {
    id, label, kind: "code", value: src.slice(start, end), allow: ["code"],
    splice: (v) => ({ start, end, text: empty && v !== "" ? `${start === open.end ? "\n" : ""}${v}\n` : v }),
  };
}

/** One table cell. The cell boundaries are the parser's (md-table splitRow): unescaped pipes only. */
export function cellFields(id: string, row: MdLine): MdField[] {
  const visible = row.text;
  const from = visible.startsWith("|") ? 1 : 0;
  const to = visible.length > from && visible.endsWith("|") ? visible.length - 1 : visible.length;
  const cuts = [from - 1];
  for (let i = from; i < to; i++) if (visible[i] === "|" && visible[i - 1] !== "\\") cuts.push(i);
  cuts.push(to);
  return cuts.slice(1).map((cut, c) => {
    const inner = visible.slice(cuts[c] + 1, cut);
    const text = inner.trim();
    const lead = text === "" ? Math.min(1, inner.length) : inner.length - inner.trimStart().length;
    const start = row.body + cuts[c] + 1 + lead;
    const end = start + text.length;
    return {
      id: `${id}.${c}`, label: word("text"), kind: "line" as const, value: text.replace(/\\\|/g, "|"), allow: ["row" as const],
      ...(text === "<<" || text === "^^" ? { locked: true } : {}),
      splice: (v: string) => (/[\r\n]/.test(v) ? null : { start, end, text: v.replace(/\|/g, "\\|") }),
    };
  });
}

/** `[ ] ` / `[x] ` at the head of a list item. */
export function checkFields(src: string, id: string, line: MdLine): MdField[] {
  const box = line.body + 1;
  const rest = line.text.match(/^\[[ xX]\]\s+/)![0].length;
  return [
    { id: `${id}.done`, label: word("done"), kind: "check", value: src[box] === " " ? "" : "x", allow: ["li"], splice: (v) => ({ start: box, end: box + 1, text: v ? "x" : " " }) },
    lineField(src, `${id}.c`, word("task"), line, [line.body + rest, line.body + line.text.length]),
  ];
}
