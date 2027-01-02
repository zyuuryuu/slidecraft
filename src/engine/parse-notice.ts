/**
 * parse-notice.ts — the side-channel a parse pass uses to report a fallback that
 * ONLY the parser can see: the raw lines it dropped are gone from SlideIR the
 * moment parsing decides what to keep, so deck-diagnostics (which only sees the
 * parsed DeckIR) can't reconstruct the fact afterward (#148). Mirrors
 * distillDeckReport's `{ deck, newIndices }` side-channel shape — a plain data
 * type, no imports (R2).
 */

/**
 * `table-dropped`: a GFM table was found in a slide's body, but a GENUINE 2nd+ table also existed
 * alongside it — only ONE native table survives per slide today, so that additional table (and
 * anything around it) is discarded (md-slide-parser #148). Surrounding PROSE around a SINGLE table
 * no longer triggers this: #101 fixed the parser to keep it (merged into idx "1", coexisting beside
 * the table) instead of dropping it, so this notice now fires ONLY when a 2nd table is present.
 * #412: the `<!-- col -->` path reports the same kind when a later column's table replaces an earlier
 * column's ("last wins" there — the earlier table and the rest of its column are what's lost).
 * #392 段 1: every table now survives in SlideIR `figures`, so the parser no longer emits table-dropped /
 * image-dropped / meta-key-dropped. The kinds stay because the review-rule ids are MCP-visible (段 3).
 *
 * `image-dropped` / `meta-key-dropped`: sub-classifications of a table-dropped leftover — the
 * discarded content happened to be SHAPED like an image line / an unrecognized `Key: Value` line.
 * Outside a table-drop, these same shapes are RECONSTRUCTABLE from the parsed body text (they fall
 * through to a plain paragraph verbatim), so deck-diagnostics detects them there instead (R2) using
 * the SAME IMAGE_MARKDOWN_RE / unrecognizedMetaKey below — only when a 2nd table's collision
 * swallows the raw line before it can become a paragraph does the PARSER have to report it.
 */
/*
 * (`figure-dropped` #391 was a parser notice for a 2nd figure of one kind overwriting the 1st. #392 段 1
 * keeps every figure in SlideIR `figures`, so the parser no longer drops one; the same review rule id
 * is now derived from the DeckIR by deck-diagnostics while 2nd+ figures are not yet drawn.)
 */
/*
 * `pre-separator-dropped` (#451): on a grouped slide (`<!-- col -->` / kpi / step / card / compare /
 * before-after), body written BEFORE the first separator is discarded — each section starts at its
 * marker, so column 1 needs a marker of its own. Only the parser sees those raw leading lines
 * (splitBySeparator's `leading`), hence a notice. The drop itself is unchanged (treating that text
 * as section 1 is a separate oversight call, #451 案 2).
 */
/*
 * `mark-dropped` (#858): a `<!-- mark: … -->` line that is malformed, or has no body image directly above
 * it (blank lines aside), so no mark is drawn. The parser consumes the line (it is a directive comment,
 * never body text), so only it can report the loss. detail = the reason, in words.
 */
export type ParseNoticeKind =
  | "table-dropped"
  | "image-dropped"
  | "meta-key-dropped"
  | "pre-separator-dropped"
  | "mark-dropped"
  | "highlight-dropped"
  | "column-width-invalid"; // `<!-- col width=… -->` whose width is not 10%–90% (the column itself is kept)

export interface ParseNotice {
  kind: ParseNoticeKind;
  /** meta-key-dropped: the unrecognized key (e.g. "Meta").
   *  pre-separator-dropped: the slide's SeparatorType (e.g. "col", "beforeAfter").
   *  mark-dropped / highlight-dropped (a `<!-- highlight: … -->` line, ADR-0050): why the line was not used. */
  detail?: string;
}

/** A ParseNotice once its originating block is known to have become slide `slideIndex`. */
export interface SlideParseNotice extends ParseNotice {
  slideIndex: number;
}

/** A line/paragraph shaped like `![alt](src)` — an image line that never became an embedded image
 *  (2nd+ image, or an unsupported src). Shared by md-slide-parser (scanning raw dropped lines) and
 *  deck-diagnostics (scanning surviving body-paragraph text) — same shape, checked in two places
 *  depending on whether the line survived into SlideIR or was swallowed by a table drop. */
export const IMAGE_MARKDOWN_RE = /!\[[^\]]*\]\([^)]+\)/;

/** `Category:` / `Date:` / `Footer:` are the only recognized title-slide meta keys (slide-roles.ts).
 *  Any OTHER `Key: Value`-shaped line — matching the parser's own recognized-field regex shape, minus
 *  the key — is unrecognized. Returns the key, or null if `line` doesn't have this shape at all. */
const RECOGNIZED_META_KEYS = new Set(["category", "date", "footer"]);
export function unrecognizedMetaKey(line: string): string | null {
  const m = /^([A-Za-z]+):\s*(.+)$/.exec(line.trim());
  if (!m || RECOGNIZED_META_KEYS.has(m[1].toLowerCase())) return null;
  return m[1];
}
