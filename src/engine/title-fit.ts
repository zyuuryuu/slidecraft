/**
 * title-fit.ts — #437: shrink an over-long slide title until it fits its title box (R7 pre-computation).
 *
 * PowerPoint's autofit is not recomputed until the text is edited (R7), and most templates' title
 * bodyPr carries no autofit at all (Midnight: `wrap="square" anchor="t"` → the wrapped line spills out
 * of the box), so the size is computed HERE and baked into the title runs (`sz`). ONE function
 * (fitTitle) is read by all three consumers so they cannot disagree (R8):
 *   - export   — placeholder-filler bakes `titleRunSz` into the title runs
 *   - preview  — SlidePreview renders the title placeholder at `titleFontPt`
 *   - review   — deck-diagnostics warns `title-overflow` iff `fits` is false (never-silent)
 * A title that already fits returns its base size → nothing is baked → output stays byte-identical.
 *
 * Text width uses the SAME estimate the diagram shrink shares between SVG and PPTX (#228,
 * draw-target: CJK ≈ 1em, Latin ≈ 0.55em, errs wide); the box uses placeholderFitBox's inset (0.1in)
 * and line height (1.2em). Pure logic (R2): no DOM / Tauri.
 */

import type { SlideIR, PlaceholderContent, Paragraph } from "./slide-schema";
import { slideIdxRole } from "./template-catalog";
import { wrapToWidth } from "./draw-target";

/**
 * Legibility floor as a share of the template's own title size. A ratio, not an absolute pt: title
 * placeholders in the committed corpus run from 10.5pt (card headings) to 64pt (statements), so one
 * absolute floor is either meaningless for the big ones or unreachable for the small ones.
 * Calibration (Midnight Content, 28pt in 10.0×0.52in): floor 19.6 → the smallest step is 20pt, still
 * above every Midnight Content body size (13–16pt), so the title keeps its heading rank. The Issue's
 * repro title shrinks to 22pt and fits; a title needing < 20pt is reported, not shrunk further.
 */
export const TITLE_MIN_SCALE = 0.7;

export const INSET_IN = 0.1; // placeholderFitBox's pad (template-catalog)
const LINE_HEIGHT = 1.2; // placeholderFitBox's line height (template-catalog)
const STEP_PT = 1;

export interface TitleFit {
  /** The template's title size (pt). */
  basePt: number;
  /** The size the title is drawn at: basePt when it fits, else the largest fitting step ≥ minPt. */
  fontPt: number;
  /** Floor (pt) = basePt × TITLE_MIN_SCALE. */
  minPt: number;
  /** false ⇔ even at the floor the title needs more lines than the box holds. */
  fits: boolean;
  /** Estimated lines at fontPt vs lines the box holds at fontPt. */
  lines: number;
  maxLines: number;
}

/** The slide's content for a role (title idx 0/15, body idx 1/2..9) — the content object binding
 *  carries by reference, so `content === slideRoleContent(slide, "title")` identifies the title box. */
export function slideRoleContent(slide: SlideIR, role: "title" | "body"): PlaceholderContent | undefined {
  const hasCtr = slide.placeholders.some((p) => p.idx === "0");
  return slide.placeholders.find((p) => slideIdxRole(p.idx, hasCtr) === role);
}

const textOf = (p: Paragraph) => p.segments.map((s) => s.text).join("");

/** Estimated wrapped lines of `paragraphs` at `pt` in a box, and the lines the box holds. Also read by
 *  kpi-overflow (#643: a KPI value must stay on one line) so there is ONE width estimate (R8). */
export function measureLines(paragraphs: readonly Paragraph[], style: { w: number; h: number }, pt: number): { lines: number; maxLines: number } {
  const maxW = (style.w - 2 * INSET_IN) * 72; // pt, same unit as estTextWidth(…, pt)
  const lines = paragraphs.reduce((n, p) => n + (textOf(p) ? wrapToWidth(textOf(p), maxW, pt).length : 1), 0);
  // A title box shorter than one line still shows one line (title bands are often < 1.2em tall).
  const maxLines = Math.max(1, Math.floor(Math.max(style.h - 2 * INSET_IN, 0) / ((pt / 72) * LINE_HEIGHT)));
  return { lines, maxLines };
}

/** The share of the box width past which a line that fits by estimate may still wrap in the app that opens the PPTX. */
const TIGHT_LINE = 0.75;

/** One line by measureLines' estimate, but with little width to spare: other apps widen it (LibreOffice puts a gap
 *  between digits and kanji, a substitute font is wider), so "420時間" broke after 時. Such a line is told not to wrap. */
export function isTightLine(paragraphs: readonly Paragraph[], style: { w: number; h: number; fontSize: number }): boolean {
  if (paragraphs.length !== 1 || style.fontSize <= 0 || !textOf(paragraphs[0]).trim()) return false;
  const lines = (w: number) => measureLines(paragraphs, { w, h: style.h }, style.fontSize).lines;
  return lines(style.w) === 1 && lines((style.w - 2 * INSET_IN) * TIGHT_LINE + 2 * INSET_IN) > 1;
}

/** Height (in) of a title box that holds `lines` lines at the smallest size fitTitle shrinks to (#1014). */
export function titleBoxHeight(basePt: number, lines: number): number {
  const floorPt = basePt - Math.floor((basePt * (1 - TITLE_MIN_SCALE)) / STEP_PT + 1e-9) * STEP_PT;
  return (lines * floorPt * LINE_HEIGHT) / 72 + 2 * INSET_IN + 0.001; // +0.001: EMU rounding must not lose a line
}

/** Step the title size down from the template's size until the estimate fits the box (or the floor). */
export function fitTitle(paragraphs: readonly Paragraph[], style: { w: number; h: number; fontSize: number }): TitleFit {
  const basePt = style.fontSize;
  const minPt = basePt * TITLE_MIN_SCALE;
  const unchanged = { basePt, fontPt: basePt, minPt, fits: true, lines: 0, maxLines: 0 };
  // Nothing to measure (no text, no size, no usable width) → leave the title alone.
  if (basePt <= 0 || style.w <= 2 * INSET_IN + basePt / 72 || !paragraphs.some((p) => textOf(p).trim())) return unchanged;

  let last = { pt: basePt, ...measureLines(paragraphs, style, basePt) };
  for (let pt = basePt; pt >= minPt; pt -= STEP_PT) {
    last = { pt, ...measureLines(paragraphs, style, pt) };
    if (last.lines <= last.maxLines) return { basePt, fontPt: pt, minPt, fits: true, lines: last.lines, maxLines: last.maxLines };
  }
  return { basePt, fontPt: last.pt, minPt, fits: false, lines: last.lines, maxLines: last.maxLines };
}

/** A last line of this many characters or fewer looks like a mistake ("システム構 / 成"). */
const WIDOW_CHARS = 2;
/** How far the title may shrink to pull such a line up. */
const WIDOW_MIN_SCALE = 0.85;

/** Does the text break in a box so that its last line holds only one or two characters? */
export function endsInWidow(paragraph: Paragraph, style: { w: number }, pt: number): boolean {
  const wrapped = wrapToWidth(textOf(paragraph), (style.w - 2 * INSET_IN) * 72, pt);
  return wrapped.length > 1 && [...wrapped[wrapped.length - 1].trim()].length <= WIDOW_CHARS;
}

/** The largest size, down to WIDOW_MIN_SCALE of the template's, at which a title whose last line holds only one or two
 *  characters takes a line less; undefined when it has no such line, or no size helps. */
function withoutWidow(paragraphs: readonly Paragraph[], style: { w: number; h: number; fontSize: number }, fontPt: number): number | undefined {
  if (paragraphs.length !== 1 || !endsInWidow(paragraphs[0], style, fontPt)) return undefined;
  const { lines } = measureLines(paragraphs, style, fontPt);
  for (let pt = fontPt - STEP_PT; pt >= style.fontSize * WIDOW_MIN_SCALE; pt -= STEP_PT) {
    if (measureLines(paragraphs, style, pt).lines < lines) return pt;
  }
  return undefined;
}

/** The pt the title box is drawn at when `content` is the slide's title and it had to shrink; else
 *  undefined (= the template's size, untouched). Shared by export and preview.
 *  @param noWidow also shrink a little rather than leave one or two characters on the last line (bundled templates). */
export function titleFontPt(slide: SlideIR, content: PlaceholderContent, style: { w: number; h: number; fontSize: number }, noWidow = false): number | undefined {
  if (content !== slideRoleContent(slide, "title")) return undefined;
  const fit = fitTitle(content.paragraphs, style);
  const fontPt = (noWidow && fit.lines > 1 ? withoutWidow(content.paragraphs, style, fit.fontPt) : undefined) ?? fit.fontPt;
  return fontPt < fit.basePt ? fontPt : undefined;
}
