/**
 * md-form-lines.ts — one slide's Markdown as LINES WITH SOURCE OFFSETS, for the auto-generated form (prototype).
 *
 * The form never rebuilds the Markdown: every edit replaces a range of the original string, so it needs to
 * know where each line and its content sit. What a line IS (list item, separator, field row, table row,
 * comment …) is asked of the parser's own predicates (R8) — this file adds only the offsets.
 * Pure logic (R2).
 */
import { matchListItem } from "./list-markers";
import { matchSeparator, type SeparatorType } from "./md-separators";
import { matchFieldRow, type FieldKind } from "./field-rows";
import { isTableRow, isSeparatorCells } from "./md-table";
import { COMMENT_ONLY_RE, DIRECTIVE_COMMENT_RE, commentUnitEnd } from "./md-comments";
import { measureIndent } from "./paragraph-nesting";

export type LineKind =
  | "blank" | "h1" | "h2" | "h3" | "quote" | "li" | "row" | "rowsep" | "fence" | "code"
  | "sep" | "directive" | "note" | "comment" | "meta" | "field" | "image" | "rule" | "text";

export interface MdLine {
  kind: LineKind;
  /** Source offsets of the line, without its line break. */
  start: number;
  end: number;
  /** Source offset where the line's own text starts (after `### `, `- `, `Takeaway: ` …). */
  body: number;
  /** Leading whitespace, in spaces. */
  indent: number;
  /** The line's own text (source.slice(body, end), right-trimmed). */
  text: string;
  ordered?: boolean; // li
  sep?: { type: SeparatorType; current: boolean };
  field?: FieldKind;
  meta?: "category" | "date" | "footer";
  lang?: string; // the opening fence
}

const META_RE = /^(Category|Date|Footer):\s*(.+)$/i;
const IMAGE_RE = /^!\[[^\]]*\]\([^)]+?\)(?:\{[^}]*\})?$/;
const NOTE_RE = /^<!--\s*note\s*-->$/;
const cellsOf = (t: string) => t.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

/** Classify one trimmed line outside fences / comments. `tail` = its own text (always the line's end). */
function classify(t: string): Omit<MdLine, "start" | "end" | "body" | "indent" | "text"> & { tail: string } {
  if (t === "") return { kind: "blank", tail: "" };
  if (t === "---") return { kind: "rule", tail: "" };
  const sep = matchSeparator(t);
  if (sep) return { kind: "sep", sep, tail: "" };
  if (NOTE_RE.test(t)) return { kind: "note", tail: "" };
  if (DIRECTIVE_COMMENT_RE.test(t)) return { kind: "directive", tail: t };
  if (COMMENT_ONLY_RE.test(t)) return { kind: "comment", tail: t };
  const h = t.match(/^(#{1,3})\s+(.*)$/);
  if (h) return { kind: `h${h[1].length}` as "h1" | "h2" | "h3", tail: h[2] };
  const field = matchFieldRow(t);
  if (field) return { kind: "field", field: field.kind, tail: field.value };
  const meta = t.match(META_RE);
  if (meta) return { kind: "meta", meta: meta[1].toLowerCase() as MdLine["meta"], tail: meta[2] };
  if (IMAGE_RE.test(t)) return { kind: "image", tail: t };
  const q = t.match(/^>\s?(.*)$/);
  if (q) return { kind: "quote", tail: q[1] };
  if (isTableRow(t)) return { kind: "row", tail: t };
  if (t.startsWith("|") && isSeparatorCells(cellsOf(t))) return { kind: "rowsep", tail: t };
  const li = matchListItem(t);
  if (li) return { kind: "li", ordered: li.ordered, tail: li.content };
  return { kind: "text", tail: t };
}

export function readLines(src: string): MdLine[] {
  const raw = src.split("\n");
  const out: MdLine[] = [];
  let offset = 0;
  let inFence = false;
  let commentEnd = -1;
  raw.forEach((full, i) => {
    const line = full.endsWith("\r") ? full.slice(0, -1) : full;
    const start = offset;
    const end = start + line.length;
    offset += full.length + 1;
    const t = line.trim();
    const visibleEnd = start + line.trimEnd().length;
    const put = (c: ReturnType<typeof classify>) => {
      const { tail, ...rest } = c;
      out.push({ ...rest, start, end, body: visibleEnd - tail.length, indent: measureIndent(line), text: tail });
    };
    if (!inFence && i > commentEnd) commentEnd = commentUnitEnd(raw, i);
    if (i <= commentEnd) return put({ kind: "comment", tail: t });
    if (t.startsWith("```")) {
      inFence = !inFence;
      return put({ kind: "fence", tail: "", ...(inFence ? { lang: t.slice(3).trim().toLowerCase() } : {}) });
    }
    if (inFence) { out.push({ kind: "code", start, end, body: start, indent: 0, text: line }); return; }
    put(classify(t));
  });
  return out;
}
