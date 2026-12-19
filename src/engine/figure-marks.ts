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
const LABEL_RE = /^"([^"]*)"$/;

export type MarkParse = { mark: FigureMark } | { error: string };

/** True iff the trimmed line is a `<!-- mark: … -->` directive. */
export function isMarkLine(trimmed: string): boolean {
  return MARK_LINE_RE.test(trimmed);
}

/** Split the payload into tokens: bare words, and one double-quoted label kept whole (spaces inside). */
function tokens(payload: string): string[] | null {
  const re = /"[^"]*"|[^\s"]+/g;
  if (payload.replace(re, "").trim() !== "") return null; // a stray `"` (unclosed label) is malformed
  return payload.match(re) ?? [];
}

/** Parse a mark directive line → the mark, or the reason it is malformed; null when it is not one. */
export function parseMarkLine(trimmed: string): MarkParse | null {
  const m = MARK_LINE_RE.exec(trimmed);
  if (!m) return null;
  const toks = tokens(m[1].trim());
  if (!toks) return { error: "ラベルの \" が閉じていません" };
  const [shape, ...rest] = toks;
  if (shape !== "circle" && shape !== "rect") return { error: `形「${shape ?? ""}」は使えません（circle か rect）` };
  const nums = rest.slice(0, 4).map((t) => PCT_RE.exec(t)?.[1]);
  if (nums.length < 4 || nums.some((n) => n === undefined)) return { error: "位置は x y 幅 高さ の 4 つを % で書きます（例: 62% 40% 14% 10%）" };
  const [x, y, w, h] = nums.map(Number);
  if (!(w > 0 && h > 0)) return { error: "幅と高さは 0% より大きくします" };
  const extra = rest.slice(4);
  const label = extra.length === 1 ? LABEL_RE.exec(extra[0])?.[1] : undefined;
  if (extra.length > 1 || (extra.length === 1 && label === undefined)) return { error: "位置の後に書けるのは \"ラベル\" 1 つだけです" };
  const text = label?.trim();
  return { mark: { shape, x, y, w, h, ...(text ? { label: text } : {}) } };
}

/** The directive line for a mark — the parser's inverse. Percentages rounded to 2 decimals. */
export function markLine(mark: FigureMark): string {
  const n = (v: number) => `${Math.round(v * 100) / 100}%`;
  const label = mark.label ? ` "${mark.label.replace(/"/g, "'").replace(/-->/g, "->")}"` : "";
  return `<!-- mark: ${mark.shape} ${n(mark.x)} ${n(mark.y)} ${n(mark.w)} ${n(mark.h)}${label} -->`;
}

/**
 * The parser's side of attachment: while a slide's lines are scanned, remembers the body image just
 * above (blank lines may sit between) and hands each mark line to it. Any other non-blank line ends that
 * image's run. `report` receives the reason a mark line could not be used (→ mark-dropped notice).
 */
export function createMarkAttacher(report: (reason: string) => void) {
  let targets: Array<{ marks?: FigureMark[] }> | null = null;
  return {
    /** A body image line: the marks that follow go to it (every copy of it shares one array). */
    image(...objs: Array<{ marks?: FigureMark[] }>): void {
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
      else if (!targets) report("直前に画像がありません（mark は画像の行のすぐ下に書きます）");
      else {
        const list = targets[0].marks ?? [];
        list.push(r.mark);
        for (const t of targets) t.marks = list;
      }
      return true;
    },
  };
}
