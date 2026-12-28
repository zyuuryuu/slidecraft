/**
 * md-table.ts — GitHub-flavoured Markdown table parsing + serialization.
 *
 * A table is consecutive `| a | b |` rows whose SECOND line is a `|---|---|`
 * separator. Pure string utilities (R2), shared by md-slide-parser (author) and
 * md-serializer (round-trip back to Markdown).
 */

function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  // split on UNescaped pipes only, then unescape `\|` → `|`
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}

/** Cells that read back as a `|---|:-:|` separator row (an all-dash row is not representable as data). */
export function isSeparatorCells(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-+:?$/.test(c));
}

function isSeparator(line: string): boolean {
  return isSeparatorCells(splitRow(line));
}

/** What a separator cell says about its column: `:--` left, `:-:` center, `--:` right, `---` nothing (auto). */
export type ColumnAlign = "auto" | "left" | "center" | "right";
const SEPARATOR: Record<ColumnAlign, string> = { auto: "---", left: ":--", center: ":-:", right: "--:" };

const alignOf = (sep: string | undefined): ColumnAlign => {
  const [l, r] = [!!sep?.startsWith(":"), !!sep?.endsWith(":")];
  return l && r ? "center" : l ? "left" : r ? "right" : "auto";
};

/** A `| … |` table row (not the separator). */
export function isTableRow(line: string): boolean {
  const t = line.trim();
  return t.startsWith("|") && t.indexOf("|", 1) !== -1 && !isSeparator(line);
}

export interface ParsedTable { rows: string[][]; align?: ColumnAlign[]; consumed: number }

/**
 * Parse a contiguous GFM table starting at lines[0]; returns the rectangular rows
 * (header first), the columns' alignment (absent when no column names one) + how many lines it consumed, or null if lines[0..1] aren't a table.
 */
export function parseMarkdownTable(lines: string[]): ParsedTable | null {
  if (lines.length < 2 || !isTableRow(lines[0]) || !isSeparator(lines[1])) return null;
  const header = splitRow(lines[0]);
  const ncol = header.length;
  const rows: string[][] = [header];
  let i = 2;
  for (; i < lines.length; i++) {
    if (!isTableRow(lines[i])) break;
    const cells = splitRow(lines[i]);
    while (cells.length < ncol) cells.push(""); // pad short rows so the grid is rectangular
    rows.push(cells.slice(0, ncol));
  }
  const seps = splitRow(lines[1]);
  const align = header.map((_, c) => alignOf(seps[c]));
  return { rows, ...(align.some((a) => a !== "auto") ? { align } : {}), consumed: i };
}

/** Serialize rows back to a GFM table (header row + separator + body). */
export function tableToMarkdown(rows: string[][], align: readonly ColumnAlign[] = []): string {
  if (rows.length === 0) return "";
  const esc = (c: string) => c.replace(/\|/g, "\\|");
  const fmt = (r: string[]) => `| ${r.map(esc).join(" | ")} |`;
  const sep = `| ${rows[0].map((_, c) => SEPARATOR[align[c] ?? "auto"]).join(" | ")} |`;
  const [head, ...body] = rows;
  return [fmt(head), sep, ...body.map(fmt)].join("\n");
}
