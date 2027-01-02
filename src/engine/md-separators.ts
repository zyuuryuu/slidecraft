/**
 * md-separators.ts — Column / KPI / step separator detection + line trimming for
 * a slide body (`<!-- col -->` / `<!-- kpi -->` / `<!-- step -->` / `<!-- card -->` / `<!-- compare -->`,
 * and the `<!-- before -->` / `<!-- after -->` pair). Split from md-slide-parser.ts for R1. Pure string
 * utilities, no imports.
 */
// ── The slide separator (`---`) ──

/** The line that ends a slide, when it is outside a ``` fence. The ONE judgment (R8) for the splitter
 *  (md-parser) and the two writers that must not produce it by accident (keepTypedLines, notes-escape). */
export const isSlideSeparator = (line: string): boolean => line.trim() === "---";

/** A line that opens or closes a ``` fence — the splitter's own test. */
export const isFenceLine = (line: string): boolean => line.trim().startsWith("```");

/** Which of `lines` the reader takes as fenced: `inside[i]` = between a closed ``` pair; `unclosed` = the index of
 *  a last ``` with no partner (−1 = none), which would swallow every following slide (#1017). */
export function fenceState(lines: string[]): { inside: boolean[]; unclosed: number } {
  const fences = lines.flatMap((l, i) => (isFenceLine(l) ? [i] : []));
  const unclosed = fences.length % 2 === 1 ? fences[fences.length - 1] : -1;
  let open = false;
  const inside = lines.map((l, i) => {
    if (i === unclosed || !isFenceLine(l)) return open;
    open = !open;
    return false;
  });
  return { inside, unclosed };
}

/** #998 / #1017: one written piece of a slide (a body's text, a figure block …) → the same piece with typed
 *  notation kept as text. No piece holds a slide separator or half a fence of its own, so a `---` outside ``` and
 *  a ``` with no partner are always lines somebody typed. They are written as `>---` / `>``` `, which the reader
 *  has always taken as the plain text (a `>` with no space is never the subtitle), so the reading rules stay as
 *  they were. Give it one piece at a time: joined, a typed ``` would pair up with a figure's. Speaker notes have
 *  their own form (notes-escape). */
export function keepTypedLines(piece: string): string {
  const lines = piece.split("\n");
  const { inside, unclosed } = fenceState(lines);
  return lines.map((l, i) => (i === unclosed || (!inside[i] && isSlideSeparator(l)) ? `>${l.trim()}` : l)).join("\n");
}

// ── Detect separator type in lines ──

export type SeparatorType = "col" | "kpi" | "step" | "card" | "compare" | "beforeAfter";

/** The kinds whose separator may carry the `*` that sets one item off. The ONE list (R8): reader, writer, form, drawing. */
const MARKABLE: readonly string[] = ["step", "card", "compare"];
export const takesMark = (kind: string | undefined): boolean => kind !== undefined && MARKABLE.includes(kind);

/** The role of region `ordinal` (1-based) in a before/after group — region 1 is Before, every later one
 *  After. The ONE definition of that mapping (R8): marker write-back and role labels both read it. */
export function beforeAfterRole(ordinal: number): "before" | "after" {
  return ordinal === 1 ? "before" : "after";
}

/** `<!-- col width=40% -->` (ADR-0056): HTML's attribute form, as Pandoc and Quarto write a column's width. */
const COL_WIDTH_RE = /^<!--\s*col\s+width\s*=\s*(.*?)\s*-->$/;
/** The widths a column may be given (%). */
export const COL_WIDTH_MIN = 10, COL_WIDTH_MAX = 90;
/** `40%` / `"40%"` / `'40%'` → 40. Anything else, or a width out of range → undefined. */
function columnWidthOf(value: string): number | undefined {
  const m = value.match(/^(["']?)(\d+(?:\.\d+)?)%\1$/);
  const n = m ? Number(m[2]) : NaN;
  return n >= COL_WIDTH_MIN && n <= COL_WIDTH_MAX ? n : undefined;
}
/** The separator of a column with (or without) a width — the inverse of matchSeparator. */
export const columnLine = (width: number | null | undefined): string => (width ? `<!-- col width=${width}% -->` : "<!-- col -->");

/** A separator line: `<!-- col|kpi|step|card|compare|before|after -->`, or one with a `*` — the
 *  CURRENT step (#401), the recommended option, the card to look at. Only MARKABLE kinds take it; `<!-- kpi * -->`
 *  etc. stay non-separators. `before`/`after` are ONE family (beforeAfter, #402):
 *  either word opens a region, meaning is POSITIONAL (beforeAfterRole). */
export function matchSeparator(line: string): { type: SeparatorType; current: boolean; width?: number | "invalid" } | null {
  const col = line.trim().match(COL_WIDTH_RE);
  if (col) return { type: "col", current: false, width: columnWidthOf(col[1]) ?? "invalid" };
  const m = line.trim().match(/^<!--\s*(col|kpi|step|card|compare|before|after)\s*(\*)?\s*-->$/);
  if (!m || (m[2] && !takesMark(m[1]))) return null;
  const type = m[1] === "before" || m[1] === "after" ? "beforeAfter" : (m[1] as SeparatorType);
  return { type, current: !!m[2] };
}

export function detectSeparator(lines: string[]): SeparatorType | null {
  for (const line of lines) {
    const m = matchSeparator(line);
    if (m) return m.type;
  }
  return null;
}

/** The `#` title of a slide in columns, looked for from line `from`. What stands before it is returned in `before`, to be
 *  read like the rest (#1331: it vanished); only a marker with nothing of its own goes to `early` (#1137), for the cell
 *  that starts after the title. `next` = the line after the title. A `#` inside a ``` fence is not a title. */
export function titleOfColumns(lines: string[], from: number, sepType: SeparatorType): { title?: string; before: string[]; early?: string; next: number } {
  let fenced = false;
  const at = lines.findIndex((l, i) => {
    if (i < from) return false;
    if (isFenceLine(l)) fenced = !fenced;
    return !fenced && /^#\s+/.test(l.trim());
  });
  if (at < 0) return { before: [], next: from };
  const before = lines.slice(from, at);
  let early: string | undefined;
  while (before.length > 0 && (before[before.length - 1].trim() === "" || matchSeparator(before[before.length - 1])?.type === sepType)) {
    const line = before.pop()!;
    if (line.trim()) early = line;
  }
  return { title: lines[at].trim().replace(/^#+\s+/, ""), before, early, next: at + 1 };
}

// ── Split lines by separator comment ──

/** Sections between `sepType` separators, plus the 1-based ordinals of the sections whose separator
 *  carried the current-step `*` (#401; always empty for non-step kinds). `leading` is the lines
 *  BEFORE the first separator: they are still dropped (title/subtitle were consumed upstream, and
 *  treating the rest as section 1 is a separate call, #451 案 2), but the caller can now see them —
 *  a non-blank leading line means body text the author will lose (#451). */
export function splitBySeparator(
  lines: string[],
  sepType: SeparatorType,
): { sections: string[][]; currentSections: number[]; leading: string[]; widths: (number | "invalid" | null)[] } {
  const widths: (number | "invalid" | null)[] = [];
  const sections: string[][] = [];
  const currentSections: number[] = [];
  const leading: string[] = [];
  let current: string[] = [];
  let inSection = false;

  for (const line of lines) {
    const sep = matchSeparator(line);
    if (sep && sep.type === sepType) {
      if (inSection) {
        sections.push(current);
      }
      current = [];
      inSection = true;
      if (sep.current) currentSections.push(sections.length + 1);
      widths.push(sep.width ?? null);
    } else if (inSection) {
      current.push(line);
    } else {
      leading.push(line); // before the first separator — dropped, but reported via `leading` (#451)
    }
  }

  if (inSection) {
    sections.push(current);
  }

  return { sections, currentSections, leading, widths };
}

/** `SlideIR.columnWidths` of the separators' widths: nothing when no column has one; no empty tail. */
export function columnWidthsField(widths: readonly (number | "invalid" | null)[]): { columnWidths?: (number | null)[] } {
  const list = widths.map((w) => (w === "invalid" ? null : w));
  while (list.length > 0 && list[list.length - 1] === null) list.pop();
  return list.length > 0 ? { columnWidths: list } : {};
}

// ── Trim leading/trailing empty lines from body ──

export function trimBodyLines(lines: string[]): string[] {
  let start = 0;
  while (start < lines.length && lines[start].trim() === "") start++;
  let end = lines.length;
  while (end > start && lines[end - 1].trim() === "") end--;
  return lines.slice(start, end);
}
