/**
 * figure-line-attach.ts — the parser's side of the comment lines written right below a figure: `<!-- mark: … -->`
 * (figure-marks.ts, #858) and, below a table, `<!-- highlight: … -->` (table-highlight.ts, ADR-0050). They may come in any order.
 * A line that is malformed or has no figure above is reported, never silently lost. Pure (R2).
 */
import type { FigureMark, TableHighlight } from "./slide-schema";
import { isMarkLine, parseMarkLine } from "./figure-marks";
import { parseHighlightLine } from "./table-highlight";
import type { ParseNotice } from "./parse-notice";

/** What the lines below a figure add to it. */
export interface FigureLines { marks?: FigureMark[]; highlights?: TableHighlight[] }
type Target = FigureLines & { kind?: string };
export type LineReport = (notice: ParseNotice) => void;

const report = (to: LineReport, kind: "mark-dropped" | "highlight-dropped", detail: string) => to({ kind, detail });

/** True iff the trimmed line is a mark or highlight directive, well-formed or not. */
export const isFigureLine = (trimmed: string): boolean => isMarkLine(trimmed) || parseHighlightLine(trimmed) !== null;

/** What the lines collected on a figure's holder(s) add to it: only the fields that have something. */
export function linesOf(holders: readonly FigureLines[]): FigureLines {
  const marks = holders.flatMap((h) => h.marks ?? []);
  const highlights = holders.flatMap((h) => h.highlights ?? []);
  return { ...(highlights.length ? { highlights } : {}), ...(marks.length ? { marks } : {}) };
}

/** Say that the lines collected on `holders` had no table under them after all. */
export function reportOrphans(holders: readonly FigureLines[], to: LineReport): void {
  const own = linesOf(holders);
  if (own.marks) report(to, "mark-dropped", "直前の行は表になっていません（mark は表のすぐ下に書きます）");
  if (own.highlights) report(to, "highlight-dropped", "直前の行は表になっていません（highlight は表のすぐ下に書きます）");
}

/**
 * While a slide's lines are scanned, remembers the figure just above (blank lines may sit between) and hands
 * each mark / highlight line to it. Any other non-blank line ends that figure's run.
 */
export function createLineAttacher(to: LineReport) {
  let targets: Target[] | null = null;
  let table = false;
  return {
    /** A body image / diagram: the marks that follow go to it (every copy shares one array). */
    target(...objs: Target[]): void {
      targets = objs;
      table = false;
    },
    /** A table row: marks and highlights go to it. */
    tableTarget(obj: Target): void {
      targets = [obj];
      table = true;
    },
    /** Any other non-blank line: the next mark has nothing above it. */
    other(): void {
      targets = null;
    },
    /** True iff `trimmed` is a mark / highlight line (consumed: attached, or reported). */
    take(trimmed: string): boolean {
      const h = parseHighlightLine(trimmed);
      if (h) {
        if ("error" in h) report(to, "highlight-dropped", h.error);
        else if (!targets || !table) report(to, "highlight-dropped", "直前に表がありません（highlight は表のすぐ下に書きます）");
        else targets[0].highlights = [...(targets[0].highlights ?? []), h.highlight];
        return true;
      }
      const r = parseMarkLine(trimmed);
      if (!r) return false;
      if ("error" in r) report(to, "mark-dropped", r.error);
      else if (!targets) report(to, "mark-dropped", "直前に画像・表・図がありません（mark は画像の行・表・図のすぐ下に書きます）");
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
 * One column's lines (`<!-- col -->` / card / … slides) without its mark / highlight lines, plus what the ones
 * right under the column's figure say; the figure's last line is `end` (-1 = the column has none), `table` = it is a table. One
 * anywhere else in the column is reported. Fenced content is left alone.
 */
export function takeColumnLines(lines: readonly string[], end: number, table: boolean, to: LineReport): { lines: string[]; own: FigureLines } {
  const holder: FigureLines = {};
  const attacher = createLineAttacher(to);
  let inFence = false;
  const rest = lines.filter((line, i) => {
    const t = line.trim();
    if (!inFence && attacher.take(t)) return false;
    if (t.startsWith("```")) inFence = !inFence;
    if (i === end) (table ? attacher.tableTarget : attacher.target)(holder);
    else if (t) attacher.other();
    return true;
  });
  return { lines: rest, own: linesOf([holder]) };
}
