/**
 * md-body-table.ts — GFM-table-in-body extraction, shared by md-slide-parser's standard (single-body)
 * and separator (column) parsing paths. Split out of md-slide-parser.ts for R1. Pure logic (R2).
 */
import type { TableBlock } from "./slide-schema";
import { isTableRow, parseMarkdownTable, type ParsedTable } from "./md-table";

/** A parsed table as the slide keeps it. */
const tableOf = ({ rows, align }: ParsedTable): Omit<TableBlock, "placeholderIdx"> => ({ rows, header: true, ...(align ? { align } : {}) });

/** The GFM table (a `| … |` row + a `|---|` line) that starts at line `at`, and how many lines it takes. */
export function tableAt(lines: string[], at: number): { table: Omit<TableBlock, "placeholderIdx">; consumed: number } | null {
  const parsed = isTableRow(lines[at]) ? parseMarkdownTable(lines.slice(at)) : null;
  return parsed ? { table: tableOf(parsed), consumed: parsed.consumed } : null;
}

/**
 * A slide body's GFM tables (#392: ALL of them, each with the line it starts at in `trimmedBody`, so the
 * parser can order them against the slide's fenced figures) + whatever text lines are left to merge as
 * body paragraphs.
 *
 * #101 no-silent-drop: tables COEXIST with surrounding prose — the leftover lines (before, between and
 * after the tables, in order; `leftoverAt` = where each stood) are returned for the caller to fold into idx "1" beside
 * the tables.
 * (Before #392 a 2nd table could not survive, so it and the leftover were dropped with a
 * `table-dropped` notice, #148 — the SlideIR now keeps every table in `figures`.)
 */
export function extractBodyTables(trimmedBody: string[]): { tables: { table: TableBlock; start: number; end: number }[]; leftover: string[]; leftoverAt: number[] } {
  const tables: { table: TableBlock; start: number; end: number }[] = [];
  const rest: string[] = [];
  const restAt: number[] = []; // the line of `trimmedBody` each one is
  for (let i = 0; i < trimmedBody.length; ) {
    const found = tableAt(trimmedBody, i);
    if (found) {
      tables.push({ table: { ...found.table, placeholderIdx: "1" }, start: i, end: i + found.consumed });
      i += found.consumed;
    } else {
      restAt.push(i);
      rest.push(trimmedBody[i++]);
    }
  }
  return { tables, leftover: rest, leftoverAt: restAt };
}
