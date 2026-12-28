/**
 * figure-marks.ts — the `<!-- mark: … -->` line (#858, ADR-0044 D3): a red circle / box over the figure
 * written directly above it, and its inverse for the serializer. ONE grammar for both directions (R8).
 *
 *   ![管理画面](data:image/png;base64,…)
 *   <!-- mark: circle 62% 40% 14% 10% "ここを押す" -->
 *   <!-- mark: rect 5% 70% 40% 18% -->
 *
 * - shape: `circle` (an ellipse outline) or `rect` (a rounded-box outline);
 * - x y w h: left, top, width, height in PERCENT of the box the figure is actually drawn in (an image's
 *   fitted rect), so the mark keeps pointing at the same spot when the template or the box changes;
 * - an optional "label": a short note in a chip beside the mark, with an arrow to it. It may not contain
 *   `"` (the delimiter) or `-->` (it would end the comment); the serializer replaces them.
 *
 * The line is a DIRECTIVE comment (md-comments), so the comment-strip keeps it for the parser, which
 * attaches it to the figure just above (md-slide-parser). A malformed line or one with no figure above
 * is reported (mark-dropped), never silently lost. Pure (R2).
 */
import type { FigureMark } from "./slide-schema";

/** A whole trimmed line that is a mark directive (well-formed or not). */
const MARK_LINE_RE = /^<!--\s*mark:([\s\S]*?)-->$/;
const PCT_RE = /^(-?\d+(?:\.\d+)?)%$/;
const QUOTED_RE = /^"([^"]*)"$/;
const CELL_POS_RE = /^cell=(\d+),(\d+)(?::(\d+),(\d+))?$/;
const CELL_TEXT_RE = /^cell="([^"]*)"$/;
const NODE_RE = /^node=([^\s"]+)$/;

export type MarkParse = { mark: FigureMark } | { error: string };

/** True iff the trimmed line is a `<!-- mark: … -->` directive. */
export function isMarkLine(trimmed: string): boolean {
  return MARK_LINE_RE.test(trimmed);
}

/** Split the payload into tokens: bare words, `key="…"`, and a double-quoted label (spaces kept inside). */
function tokens(payload: string): string[] | null {
  const re = /[^\s"]*"[^"]*"|[^\s"]+/g;
  if (payload.replace(re, "").trim() !== "") return null; // a stray `"` (unclosed label) is malformed
  return payload.match(re) ?? [];
}

const POS_ERROR = "場所は x y 幅 高さ の 4 つを % で書くか、表なら cell=行,列 / cell=\"文字\"、図なら node=ノードid で指します（例: 62% 40% 14% 10%）";

/** A table cell target (`cell=2,3`, `cell=2,1:2,3`, `cell="文字"`), or why it is malformed; null = not one. */
export function parseCellTarget(tok: string): { where: Pick<FigureMark, "cell" | "text"> } | { error: string } | null {
  const cellPos = CELL_POS_RE.exec(tok);
  if (cellPos) {
    const [row, col, row2, col2] = cellPos.slice(1).map((v) => (v === undefined ? undefined : Number(v)));
    if (!row || !col || row2 === 0 || col2 === 0) return { error: "行と列は 1 から数えます（見出しの行が 1 行目）" };
    return { where: { cell: { row, col, ...(row2 ? { row2, col2 } : {}) } } };
  }
  const cellText = CELL_TEXT_RE.exec(tok);
  if (!cellText) return null;
  const text = cellText[1].trim();
  return text ? { where: { text } } : { error: "cell=\"…\" の文字が空です" };
}

/** The WHERE part: 4 percentages, or one cell target. */
function parseWhere(toks: string[]): { where: Omit<FigureMark, "shape" | "label">; used: number } | { error: string } {
  const cell = toks[0] ? parseCellTarget(toks[0]) : null;
  if (cell) return "error" in cell ? cell : { ...cell, used: 1 };
  const node = toks[0] ? NODE_RE.exec(toks[0]) : null;
  if (node) return { where: { node: node[1] }, used: 1 };
  const nums = toks.slice(0, 4).map((t) => PCT_RE.exec(t)?.[1]);
  if (nums.length < 4 || nums.some((n) => n === undefined)) return { error: POS_ERROR };
  const [x, y, w, h] = nums.map(Number);
  if (!(w > 0 && h > 0)) return { error: "幅と高さは 0% より大きくします" };
  return { where: { x, y, w, h }, used: 4 };
}

/** Parse a mark directive line → the mark, or the reason it is malformed; null when it is not one. */
export function parseMarkLine(trimmed: string): MarkParse | null {
  const m = MARK_LINE_RE.exec(trimmed);
  if (!m) return null;
  const toks = tokens(m[1].trim());
  if (!toks) return { error: "ラベルの \" が閉じていません" };
  const [shape, ...rest] = toks;
  if (shape !== "circle" && shape !== "rect") return { error: `形「${shape ?? ""}」は使えません（circle か rect）` };
  const where = parseWhere(rest);
  if ("error" in where) return where;
  const extra = rest.slice(where.used);
  const label = extra.length === 1 ? QUOTED_RE.exec(extra[0])?.[1] : undefined;
  if (extra.length > 1 || (extra.length === 1 && label === undefined)) return { error: "場所の後に書けるのは \"ラベル\" 1 つだけです" };
  const text = label?.trim();
  return { mark: { shape, ...where.where, ...(text ? { label: text } : {}) } };
}

/** A label / cell text as the line can hold it. */
export const quote = (s: string): string => s.replace(/"/g, "'").replace(/-->/g, "->");

/** The directive line for a mark — the parser's inverse. Percentages rounded to 2 decimals. */
export function markLine(mark: FigureMark): string {
  const n = (v: number | undefined) => `${Math.round((v ?? 0) * 100) / 100}%`;
  const c = mark.cell;
  const where = c
    ? `cell=${c.row},${c.col}${c.row2 !== undefined && c.col2 !== undefined ? `:${c.row2},${c.col2}` : ""}`
    : mark.text !== undefined
      ? `cell="${quote(mark.text)}"`
      : mark.node !== undefined
        ? `node=${mark.node}`
        : `${n(mark.x)} ${n(mark.y)} ${n(mark.w)} ${n(mark.h)}`;
  const label = mark.label ? ` "${quote(mark.label)}"` : "";
  return `<!-- mark: ${mark.shape} ${where}${label} -->`;
}

/**
 * The parser's side of attachment: while a slide's lines are scanned, remembers the body image just
 * above (blank lines may sit between) and hands each mark line to it. Any other non-blank line ends that
 * image's run. `report` receives the reason a mark line could not be used (→ mark-dropped notice).
 */
export function createMarkAttacher(report: (reason: string) => void) {
  let targets: Array<{ marks?: FigureMark[] }> | null = null;
  return {
    /** A body image line / table row: the marks that follow go to it (every copy shares one array). */
    target(...objs: Array<{ marks?: FigureMark[] }>): void {
      targets = objs;
    },
    /** Any other non-blank line: the next mark has nothing above it. */
    other(): void {
      targets = null;
    },
    /** True iff `trimmed` is a mark line (consumed: attached, or reported). */
    take(trimmed: string): boolean {
      const r = parseMarkLine(trimmed);
      if (!r) return false;
      if ("error" in r) report(r.error);
      else if (!targets) report("直前に画像・表・図がありません（mark は画像の行・表・図のすぐ下に書きます）");
      else {
        const list = targets[0].marks ?? [];
        list.push(r.mark);
        for (const t of targets) t.marks = list;
      }
      return true;
    },
  };
}

/**
 * One column's marks (`<!-- col -->` / card / … slides): the lines without them, plus the marks that sit right
 * under the column's figure, whose last line is `end` (-1 = the column has none). A mark anywhere else in the
 * column is reported. Fenced content is left alone.
 */
export function takeColumnMarks(lines: readonly string[], end: number, report: (reason: string) => void): { lines: string[]; marks: { marks?: FigureMark[] } } {
  const holder: { marks?: FigureMark[] } = {};
  const attacher = createMarkAttacher(report);
  let inFence = false;
  const rest = lines.filter((line, i) => {
    const t = line.trim();
    if (!inFence && attacher.take(t)) return false;
    if (t.startsWith("```")) inFence = !inFence;
    if (i === end) attacher.target(holder);
    else if (t) attacher.other();
    return true;
  });
  return { lines: rest, marks: holder };
}
