/**
 * distill.ts — Fit content to the template WITHOUT shrinking its fonts.
 *
 * The core "last-mile" value: when a slide's body holds more than the template's
 * placeholder can show, we DISTILL it to fit the design. The first, deterministic
 * lever is SPLIT — repack the bullets across as many slides as needed (the design
 * is respected; the deck just gets longer). Rewording/visualizing are later,
 * AI-assisted levers; this module never touches font size.
 *
 * Pure logic (R2): no DOM / Tauri / PptxGenJS. Operates on SlideIR only.
 */

import type { DeckIR, SlideIR, Paragraph } from "./slide-schema";
import type { CatalogPlaceholder, LayoutCatalog } from "./template-catalog";
import { onePage } from "./body-sections";
import { denseStyles } from "./dense-text";
import { splitFootNotes } from "./foot-notes";
import { bodyTextFit, type FitStyle } from "./text-fit";
import { pickLayout, slideIdxRole } from "./template-catalog";

export interface FitBox {
  charsPerLine: number;
  maxLines: number;
  /** The box's text style (#954): with it, fit is measured as drawn (text-fit). Without it — a bare
   *  budget — lines are counted from charsPerLine alone. */
  style?: FitStyle;
}

/** Lines `paragraphs` need in `box` and the lines it holds — the ONE fit judgment behind the split, the
 *  body-overflow warn and get_slide's capacity (R8). */
export function boxFit(paragraphs: readonly Paragraph[], box: FitBox): { lines: number; maxLines: number } {
  if (box.style) return bodyTextFit(paragraphs, box.style);
  return { lines: paragraphs.reduce((n, p) => n + paragraphLines(p, box.charsPerLine), 0), maxLines: box.maxLines };
}

/** Lines the box holds at the smallest size the text may take there (dense-text) — what a page can carry without being split. */
export function mostLines(box: FitBox): number {
  const smallest = box.style && denseStyles(box.style).at(-1);
  return smallest ? Math.floor(bodyTextFit([], smallest).maxLines) : box.maxLines;
}

/** One-line bullets the box holds, paragraph gaps included — the item budget handed to the AI. */
export function maxBullets(box: FitBox): number {
  let n = 1;
  const item: Paragraph = { bullet: true, segments: [{ text: "あ" }] };
  while (n < box.maxLines) {
    const fit = boxFit(Array.from({ length: n + 1 }, () => item), box);
    if (fit.lines > fit.maxLines) break;
    n++;
  }
  return n;
}

/** Does the text fit one page as it is drawn there: in the box, set in columns or rows, or one step smaller (body-sections)?
 *  The notes under it go to the source line (foot-notes). */
export function fitsOnePage(paragraphs: readonly Paragraph[], box: FitBox): boolean {
  if (box.style) return !!onePage(splitFootNotes(paragraphs).body, box.style);
  const { lines, maxLines } = boxFit(paragraphs, box);
  return lines <= maxLines;
}

/** Lines a paragraph occupies in a box `charsPerLine` wide (≥1). */
export function paragraphLines(p: Paragraph, charsPerLine: number): number {
  const chars = p.segments.reduce((n, s) => n + [...s.text].length, 0);
  if (charsPerLine <= 0) return 1;
  return Math.max(1, Math.ceil(chars / charsPerLine));
}

const isBlank = (p: Paragraph) => p.segments.every((s) => s.text.trim() === "");

/** The full page `cur` without its last section, which moves on with `next` when the break would cut it: a heading
 *  alone at the foot of a page, or one stray line on the next. It stays when the page would be empty without it, when
 *  the section (`rest` = what follows `cur`) does not fit one page either, or when `next` opens a new section.
 *  Blank lines at the break go. */
function sectionToCarry(cur: Paragraph[], rest: readonly Paragraph[], box: FitBox): { page: Paragraph[]; carried: Paragraph[] } {
  let end = cur.length;
  while (end > 0 && isBlank(cur[end - 1])) end--;
  const page = { page: cur.slice(0, end), carried: [] };
  let start = end - 1;
  while (start > 0 && !cur[start].heading) start--;
  while (start > 0 && cur[start - 1].heading) start--; // headings one under the other go together
  let from = start;
  while (from > 0 && isBlank(cur[from - 1])) from--;
  if (from <= 0 || (rest[0].heading && !cur[end - 1].heading)) return page;
  const stop = rest.findIndex((p, i) => i > 0 && p.heading);
  const carried = cur.slice(start);
  const fit = (more: readonly Paragraph[]) => { const f = boxFit([...carried, ...more], box); return f.lines <= f.maxLines; };
  const whole = fit(rest.slice(0, stop < 0 ? undefined : stop));
  return whole || (cur[end - 1].heading && fit(rest.slice(0, 1))) ? { page: cur.slice(0, from), carried } : page;
}

/**
 * Greedy line-packing: distribute paragraphs into chunks that each fit `maxLines`.
 * Never splits a paragraph (a single bullet stays whole). A lone paragraph taller
 * than the box becomes its own chunk and overflows — that's the reword lever's job,
 * not this one. Returns at least one chunk.
 * A section (a heading and what is under it) that fits one page is not cut in two, a page never ends with a heading
 * whose text went on to the next, and never starts with a blank line (#1193).
 */
export function packParagraphs(paragraphs: Paragraph[], box: FitBox): Paragraph[][] {
  if (box.maxLines <= 0 || box.charsPerLine <= 0) return [paragraphs];
  if (fitsOnePage(paragraphs, box)) return [paragraphs];
  const chunks: Paragraph[][] = [];
  let cur: Paragraph[] = [];
  for (const [i, p] of paragraphs.entries()) {
    const fit = boxFit([...cur, p], box);
    if (cur.length > 0 && fit.lines > fit.maxLines) {
      if (isBlank(p)) continue; // the page break stands for it
      const { page, carried } = sectionToCarry(cur, paragraphs.slice(i), box);
      if (page.length > 0) chunks.push(page);
      cur = carried;
    }
    if (cur.length > 0 || chunks.length === 0 || !isBlank(p)) cur.push(p);
  }
  if (cur.length > 0) chunks.push(cur);
  return chunks.length > 0 ? chunks : [paragraphs];
}

/** The slide's single text body among its placeholders — the shape splitSlideToFit acts on
 *  (diagrams/mermaid/multi-body slides have none). Exported so a dry-run read (get_slide's
 *  predictedSplit/capacity, #149) can measure the SAME body splitSlideToFit would split,
 *  without re-deriving which placeholder that is. */
export function soleBodyPlaceholder(slide: SlideIR) {
  if (slide.diagram || slide.mermaidBlock) return undefined;
  const hasCtrTitle = slide.placeholders.some((p) => p.idx === "0");
  const bodies = slide.placeholders.filter((p) => slideIdxRole(p.idx, hasCtrTitle) === "body");
  return bodies.length === 1 ? bodies[0] : undefined;
}

/**
 * Split a content slide whose single body overflows `box` into multiple slides,
 * repeating the title/meta on each. Returns [slide] unchanged when it fits, or
 * when the slide isn't a plain single-body content slide (diagrams, mermaid, and
 * multi-body/column slides are left to other levers).
 */
export function splitSlideToFit(slide: SlideIR, box: FitBox): SlideIR[] {
  const body = soleBodyPlaceholder(slide);
  if (!body) return [slide];

  const hasCtrTitle = slide.placeholders.some((p) => p.idx === "0");
  const chunks = packParagraphs(body.paragraphs, box);
  if (chunks.length <= 1) return [slide];

  return chunks.map((chunk, ci) => ({
    ...slide,
    // Speaker notes stay on the FIRST chunk only (ADR-0032 D1) — the spread above would
    // otherwise duplicate them onto every continuation slide.
    ...(ci > 0 ? { notes: undefined } : {}),
    // a fresh deck slide per chunk: keep title/subtitle/meta, swap the body text.
    placeholders: slide.placeholders.map((p) => {
      if (p.idx === body.idx) return { ...p, paragraphs: chunk };
      // Continuation slides get a provisional "（続き）" on the title — a placeholder
      // the AI re-title lever (or upstream) is meant to replace with a fitting title.
      if (ci > 0 && slideIdxRole(p.idx, hasCtrTitle) === "title") {
        return { ...p, paragraphs: appendTitleMarker(p.paragraphs, "（続き）") };
      }
      return p;
    }),
    // these only make sense for the original source span
    sourceLineStart: undefined,
    sourceLineEnd: undefined,
  }));
}

/** Dry-run of splitSlideToFit (#149): how many slides `slide` WOULD become in `box`, and how
 *  many paragraphs land in each, WITHOUT mutating anything. Calls splitSlideToFit itself — the
 *  exact function split_overflowing_slides runs — so the prediction can never drift from the
 *  actual split (R8). undefined when the slide doesn't split (fits, or isn't a plain
 *  single-body content slide). */
export function predictSplit(slide: SlideIR, box: FitBox): { chunks: number; boundaries: number[] } | undefined {
  const parts = splitSlideToFit(slide, box);
  if (parts.length <= 1) return undefined;
  const bodyIdx = soleBodyPlaceholder(slide)?.idx;
  const boundaries = parts.map((p) => p.placeholders.find((ph) => ph.idx === bodyIdx)?.paragraphs.length ?? 0);
  return { chunks: parts.length, boundaries };
}

/** Append a marker segment to the title's last paragraph (provisional split title). */
function appendTitleMarker(paragraphs: Paragraph[], marker: string): Paragraph[] {
  if (paragraphs.length === 0) return [{ segments: [{ text: marker }] }];
  const last = paragraphs.length - 1;
  return paragraphs.map((p, i) =>
    i === last ? { ...p, segments: [...p.segments, { text: ` ${marker}` }] } : p,
  );
}

/** The content-body fit box for the loaded template, if it has a content layout. */
export function contentBodyBox(catalog: LayoutCatalog): FitBox | undefined {
  const box = (p?: CatalogPlaceholder): FitBox | undefined =>
    p && p.charsPerLine > 0 && p.maxLines > 0 ? { charsPerLine: p.charsPerLine, maxLines: p.maxLines, ...(p.style ? { style: p.style } : {}) } : undefined;
  const best = box(pickLayout(catalog, "content", 1)?.placeholders.find((p) => p.role === "body"));
  if (best) return best;
  // Fallback: ANY content layout with a usable text body (robust on alien templates
  // where even the best-scored layout might still have a degenerate body).
  for (const e of catalog.filter((e) => e.role === "content")) {
    const b = box(e.placeholders.find((p) => p.role === "body"));
    if (b) return b;
  }
  return undefined;
}

/**
 * Distill a whole deck to fit the template: split overflowing content slides.
 * No-op when the template exposes no usable content body. Preview and export both
 * consume the distilled deck, so what you see is what's exported (WYSIWYG).
 */
export function distillDeck(deck: DeckIR, catalog: LayoutCatalog): DeckIR {
  return distillDeckReport(deck, catalog).deck;
}

/** As distillDeck, but ALSO report the NEW slide indices produced by splitting — a source slide that
 *  splits into N parts inserts continuation slides mid-deck, shifting all downstream indices, so an
 *  index-addressed follow-up (get_slide_markdown, set_slide_markdown…) would otherwise target a stale
 *  slide. `newIndices` are those post-split positions (Theme 3 S6: split's changedSlides). `offsets[k]`
 *  is where ORIGINAL slide k's first resulting part landed — lets a caller holding pre-distill,
 *  slide-indexed data (e.g. #148 parse notices) remap to post-distill indices. */
export function distillDeckReport(deck: DeckIR, catalog: LayoutCatalog): { deck: DeckIR; newIndices: number[]; offsets: number[] } {
  const box = contentBodyBox(catalog);
  if (!box) return { deck, newIndices: [], offsets: deck.slides.map((_, i) => i) };
  const slides: SlideIR[] = [];
  const newIndices: number[] = [];
  const offsets: number[] = [];
  for (const s of deck.slides) {
    offsets.push(slides.length);
    const parts = splitSlideToFit(s, box);
    if (parts.length > 1) for (let k = 0; k < parts.length; k++) newIndices.push(slides.length + k);
    slides.push(...parts);
  }
  return { deck: { ...deck, slides }, newIndices, offsets };
}

export interface IndexMapEntry {
  before: number;
  after: number;
}

/** #243: old→new slide-index correspondence for split's callers, so an index-addressed follow-up
 *  (set_slide_markdown…) doesn't have to re-`get_deck` after a split. Built from the SAME `offsets`
 *  distillDeckReport already computes (R8: no second calc) — `offsets[k]` is where original slide k's
 *  first resulting part landed. An entry is included when slide k is itself a split source (its span
 *  in the post-split deck is >1 slot) OR its position shifted; an untouched slide ahead of any split
 *  needs no entry (before === after, and it didn't split). */
export function buildIndexMap(offsets: number[], totalSlides: number): IndexMapEntry[] {
  const map: IndexMapEntry[] = [];
  for (let before = 0; before < offsets.length; before++) {
    const after = offsets[before];
    const next = before + 1 < offsets.length ? offsets[before + 1] : totalSlides;
    const isSplitSource = next - after > 1;
    if (after !== before || isSplitSource) map.push({ before, after });
  }
  return map;
}
