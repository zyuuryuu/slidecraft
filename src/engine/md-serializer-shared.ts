/**
 * md-serializer-shared.ts — the slide-content → Markdown emission PRIMITIVES shared by the two
 * serializer readouts: the plan-driven one (md-serializer-plan.ts, ADR-0030 stage B) and the legacy
 * template-less one (md-serializer.ts). Split from md-serializer.ts for R1. Pure logic (R2).
 */

import { markLine } from "./figure-marks";
import type { SlideIR, PlaceholderContent, Paragraph, FigureBlock } from "./slide-schema";
import { slideFigures } from "./slide-figures";
import { isLayoutBlock } from "./layout-block-parse";
import { slideArrange } from "./figure-placement";
import { serializeInline } from "./md-inline";
import { tableToMarkdown } from "./md-table";
import { highlightLine } from "./table-highlight";
import { orderedNumbers, listItemLine } from "./list-markers";
import { FIELD_ROWS } from "./field-rows";
import { inWrittenOrder } from "./text-above";
import { beforeAfterRole, columnLine, takesMark } from "./md-separators";
import { opensComment } from "./md-comments";
import { slideMarker, isGroupedSlide } from "./slide-markers";
import { escapeNoteLines } from "./notes-escape";

// ── Separator-layout detection (serializer-local; distinct from the title-namespace convention) ──

function isColumnLayout(layout: string): boolean {
  return layout.startsWith("Column.");
}

function isKpiLayout(layout: string): boolean {
  return layout.startsWith("KPI.");
}

function isProcessLayout(layout: string): boolean {
  return layout.startsWith("Process.");
}

/** Separator type for multi-section layouts (by canonical layout-name family). */
export function getSeparatorType(layout: string): "col" | "kpi" | "step" | null {
  if (isColumnLayout(layout)) return "col";
  if (isKpiLayout(layout)) return "kpi";
  if (isProcessLayout(layout)) return "step";
  return null;
}

/** Separator form of a slide: the ONE mapping (slide → separator kind) both readouts use (R8, #747).
 *  Order: a statement/quote marker slide (#593) is never split (the parser reads it single-body) → the
 *  slide's own group kind → the canonical layout-name family → the Columns fallback: a title + ≥2
 *  positional body regions (idx 1 and 2) is `col`, so a plain `<!-- col -->` slide (no groupKind) keeps
 *  its markers even when its layout resolves to a non-column name (e.g. Closing.* on the last slide, or
 *  a third-party template's multi-region layout). `isBody(idx)` is the caller's notion of a non-blank
 *  body region (the plan's role / the legacy content-namespace text); diagram/mermaid figures count too
 *  (#392: every one of them, from slideFigures). Tables don't: columnFigures / singleBodyFigure decide
 *  their column-scoping. */
export function slideSeparatorType(
  slide: SlideIR,
  layout: string,
  hasTitle: boolean,
  isBody: (idx: string) => boolean,
): NonNullable<SlideIR["groupKind"]> | "col" | null {
  if (slideMarker(slide)) return null;
  // #992: text and its one visual sharing a body are not columns — the reader takes no arrange line from a
  // slide split by `<!-- col -->`, so writing the text + figure pair as columns would lose the setting.
  if (slideArrange(slide)) return null;
  if (slide.columnWidths && !slide.groupKind) return "col"; // a width is written on its column
  const known = slide.groupKind ?? getSeparatorType(layout);
  if (known) return known;
  const figs = slideFigures(slide);
  const inColumns = figs.length > 0 && writtenInColumns(slide, figs);
  const figIdxs = figs.filter((f) => f.kind === "diagram" || f.kind === "mermaid" || (inColumns && f.kind === "image")).map((f) => f.placeholderIdx);
  const bodyIsh = (idx: string) => isBody(idx) || figIdxs.includes(idx);
  return hasTitle && bodyIsh("1") && bodyIsh("2") ? "col" : null;
}

/** The separator line opening region `col` (1-based) — the ONE marker writer for both readouts (R8):
 *  `<!-- step * -->` for a marked item (#401); the #402 before/after pair writes the region's
 *  positional role (beforeAfterRole — the same mapping the overlay labels draw); every other family
 *  repeats its own word. */
export function separatorLine(sepType: string, slide: SlideIR, col: number): string {
  if (takesMark(sepType) && slide.currentSteps?.includes(col)) return `<!-- ${sepType} * -->`;
  if (sepType === "col") return columnLine(slide.columnWidths?.[col - 1]);
  const word = sepType === "beforeAfter" ? beforeAfterRole(col) : sepType;
  return `<!-- ${word} -->`;
}

/** The highest column to keep for what its separator says — so a starred EMPTY trailing step (#401), or an
 *  empty last column with a width, still round-trips. 0 when nothing applies; capped at the 1..10 body-region range. */
export function lastMarkedCol(sepType: string, slide: SlideIR): number {
  if (sepType === "col") return Math.min(10, slide.columnWidths?.length ?? 0);
  if (!takesMark(sepType)) return 0;
  return Math.max(0, ...(slide.currentSteps ?? []).filter((n) => n <= 10));
}

// ── Paragraphs → Markdown lines ──

/** A PLAIN paragraph's text is, trimmed, EXACTLY one complete `<!-- … -->` comment — the shape #147's
 *  comment-only-line parser strips. Escaping only this exact shape (not "≥1 comments", not partial
 *  text) is the #165 fix's whole scope — see the leading `\<` strip in md-slide-parser.ts. */
const COMMENT_ONLY_TEXT_RE = /^<!--(?:(?!-->).)*-->$/;

export function serializeParagraphs(paragraphs: Paragraph[]): string {
  const numbers = orderedNumbers(paragraphs); // `1.` items renumbered per run (#394)
  return paragraphs
    .map((p, i) => {
      const text = serializeInline(p.segments);
      if (p.heading) return `### ${text}`;
      if (p.bullet) return listItemLine(p, numbers[i], text);
      // #165: a GUI-authored comment-only PLAIN paragraph would otherwise emit a line #147's parser
      // drops on the next parse (silent text loss). Escape its leading `<` so the line survives —
      // md-slide-parser.ts strips exactly this one leading backslash back off.
      // #588: likewise a paragraph that OPENS a comment (`<!--` … unclosed) — a later `-->` paragraph would
      // close it and the parser would drop the whole run. Same predicate as the parser (md-comments, R8).
      if (COMMENT_ONLY_TEXT_RE.test(text.trim()) || opensComment(text.trim())) return `\\${text}`;
      return text;
    })
    .join("\n");
}

// ── Get placeholder text by idx ──

function getPlaceholder(
  slide: SlideIR,
  idx: string,
): PlaceholderContent | undefined {
  return slide.placeholders.find((p) => p.idx === idx);
}

export function getPlaceholderText(slide: SlideIR, idx: string): string | undefined {
  const ph = getPlaceholder(slide, idx);
  if (!ph) return undefined;
  return serializeParagraphs(ph.paragraphs);
}

// ── Column-scoped vs. single-body figures (#100 / #392) ──

const isBodyIdx = (idx: string) => /^\d+$/.test(idx) && Number(idx) >= 1 && Number(idx) <= 10;

/** Whether the slide was written in columns: its separator kind says so, or its content sits where a slide without
 *  separators never has it — there the text is at 1, an image at 1 and any other visual at 2 beside text, else at 1. */
function writtenInColumns(slide: SlideIR, figs: readonly FigureBlock[]): boolean {
  if (isGroupedSlide(slide) || slide.columnWidths) return true;
  if (slide.placeholders.some((p) => p.idx === "0")) return false; // a title slide: idx 1 is its subtitle
  const texts = slide.placeholders.filter((p) => isBodyIdx(p.idx)).map((p) => p.idx);
  const plain = (f: FigureBlock) => parseInt(f.placeholderIdx) === (texts.includes("1") && f.kind !== "image" ? 2 : 1);
  return texts.some((idx) => idx !== "1") || !figs.every(plain);
}

/** The figures a separator (column) readout writes into their own column: every diagram/mermaid, plus
 *  each table that is COLUMN-SCOPED — sitting in its own region distinct from some OTHER real body
 *  region on the slide (a text placeholder, or another column figure, at a DIFFERENT idx) — and each image of a slide
 *  written in columns (#1140). A table that
 *  is the slide's ONLY body content, merely (mis)pinned to a Column/KPI/Process layout NAME, is not:
 *  it must still serialize single-body (group-roundtrip.test.ts #4), else the parser would re-absorb it
 *  into a manufactured column on the next round-trip. Body-region idxs only (1-10, the range the column
 *  loops iterate) — the title/subtitle idxs ("15"/"16"/"0") never count as an "other region".
 *  Shared by both serializer readouts (R8: one calculation); the list itself comes from slideFigures. */
export function columnFigures(slide: SlideIR, all: FigureBlock[] = slideFigures(slide)): FigureBlock[] {
  const inColumns = writtenInColumns(slide, all);
  const figs = all.filter((f) => (f.kind === "code" ? inColumns && isLayoutBlock(f) : f.kind !== "image" || inColumns));
  return figs.filter((f) =>
    f.kind !== "table" ||
    slide.placeholders.some((p) => isBodyIdx(p.idx) && parseInt(p.idx) !== parseInt(f.placeholderIdx)) ||
    figs.some((g) => g !== f && parseInt(g.placeholderIdx) !== parseInt(f.placeholderIdx)),
  );
}

/** Whether the slide must serialize as ONE body even on a separator layout: a code block (never column-scoped), an image or
 *  a table that is not column-scoped, or figures sharing one region on a slide that was not written in columns (#392).
 *  Shared by both readouts (R8). */
export function singleBodyFigure(slide: SlideIR): boolean {
  const all = slideFigures(slide); // one list, so `cols.includes(f)` compares the same objects
  const cols = columnFigures(slide, all);
  const idxs = cols.map((f) => parseInt(f.placeholderIdx));
  return all.some((f) => !cols.includes(f)) || (new Set(idxs).size !== idxs.length && !writtenInColumns(slide, all));
}

/** A text and its figures in the order they were written (#1325), blank-line separated, as lines. */
function textAndFigures(paragraphs: Paragraph[] | undefined, figs: readonly FigureBlock[]): string[] {
  const parts = paragraphs && figs.some((f) => f.textAbove !== undefined)
    ? inWrittenOrder(paragraphs, figs, serializeParagraphs, figureMd)
    : [...(paragraphs ? [serializeParagraphs(paragraphs)] : []), ...figs.map(figureMd)];
  return parts.flatMap((part, i) => (i === 0 ? [part] : ["", part]));
}

/** One column's Markdown: its text and its figures (#1140: a column may hold both). */
export function columnMd(col: number, figs: readonly FigureBlock[], text: PlaceholderContent | undefined): string[] {
  return textAndFigures(text?.paragraphs, figs.filter((f) => parseInt(f.placeholderIdx) === col));
}

// ── Body FIGURES (table / diagram / mermaid / code / image) → their Markdown blocks ──
// A figure is slide-level, NOT tied to the layout name. Emitting it must happen in EVERY layout branch
// (title / separator / single-body), else a figure slide mis-pinned to a Title or a Column/KPI/Process
// layout serializes to nothing (silent data loss that also blinds the AI to the figure it must preserve).

/** One figure's Markdown block (the parser reads each back into the same kind). */
export function figureMd(f: FigureBlock): string {
  const marks = "marks" in f && f.marks?.length ? f.marks : undefined;
  return marks ? [figureBody(f), ...marks.map(markLine)].join("\n") : figureBody(f); // #858: marks right below
}

function figureBody(f: FigureBlock): string {
  switch (f.kind) {
    case "table": return [tableToMarkdown(f.rows, f.align), ...(f.highlights ?? []).map(highlightLine)].join("\n"); // right below, above the marks
    case "diagram": return "```diagram\n" + f.yaml + "\n```";
    case "mermaid": return "```mermaid\n" + f.mermaid + "\n```";
    case "code": return "```" + (f.lang ?? "") + "\n" + f.content + "\n```";
    case "image": return imageLine(f);
  }
}

/** The single-body form: every body figure in slideFigures order (#392: source order), blank-line
 *  separated, or null. A BEHIND image is a backmost layer, not a body figure — it is emitted SEPARATELY
 *  (md-serializer) alongside the text/figures, never replacing them. */
export function bodyWithFigures(slide: SlideIR, body: boolean): string[] {
  const text = body ? getPlaceholder(slide, "1")?.paragraphs : undefined;
  return textAndFigures(text && serializeParagraphs(text) ? text : undefined, slideFigures(slide));
}

/** The figures alone (source order), or null. */
export function figureBlock(slide: SlideIR): string | null {
  const blocks = slideFigures(slide).map(figureMd);
  return blocks.length > 0 ? blocks.join("\n\n") : null;
}

// ── Speaker notes (#150 / ADR-0032 D1) → `<!-- note -->` + Markdown body ──
// Notes are a slide-level tail (marker to the slide's end), independent of the layout branch —
// emitted ONCE at the single dispatch point (serializeSlide), so the plan-driven and legacy
// readouts can't disagree (R8: 一本化). Must stay the LAST emission of a slide: the parser
// consumes everything after the marker as notes, so anything after it would be swallowed.
export function notesLines(slide: SlideIR): string[] {
  if (!slide.notes?.length) return [];
  return ["", "<!-- note -->", escapeNoteLines(serializeParagraphs(slide.notes).split("\n")).join("\n")];
}

// ── Field rows (#397/#398) → `Takeaway: …` / `Source: …` lines ──
// Slide-level like notes, so emitted ONCE at the dispatch point (serializeSlide) for both readouts
// (R8). One line per paragraph — the parser stacks repeated rows back into paragraphs, so multi-line
// rows round-trip. Blank paragraphs are skipped (`Source:` with no value would re-parse as body text).
export function fieldRowLines(slide: SlideIR): string[] {
  const out: string[] = [];
  for (const { name, kind } of FIELD_ROWS) {
    const ph = getPlaceholder(slide, kind);
    if (kind === "tracker" && (ph?.paragraphs.length ?? 0) > 1 && ph!.paragraphs.some((p) => p.segments.some((s) => s.bold))) continue; // the derived chapter list (deck-sections)
    for (const p of ph?.paragraphs ?? []) {
      const text = serializeInline(p.segments).trim();
      if (text) out.push(`${name}: ${text}`);
    }
  }
  return out;
}

/** The `![alt](src){…}` line for an image (shared by the body-figure and the behind-layer paths). */
export function imageLine(image: NonNullable<SlideIR["image"]>): string {
  return `![${image.alt}](${image.src})${imageAttrs(image)}`;
}

/** Serialize an image's geometry override as a `{x=…,y=…,w=…,h=…,fit=…,ar=…}` suffix (案B), or "" when
 *  the image has no override (a plain image stays `![alt](src)`). Inverse of parseImageAttrs. Numbers
 *  are rounded to 3 decimals (sub-0.001″ is below any visible tolerance) and trailing zeros trimmed. */
function imageAttrs(image: NonNullable<SlideIR["image"]>): string {
  const n = (v: number) => String(Math.round(v * 1000) / 1000);
  const parts: string[] = [];
  if (image.rect) parts.push(`x=${n(image.rect.x)}`, `y=${n(image.rect.y)}`, `w=${n(image.rect.w)}`, `h=${n(image.rect.h)}`);
  if (image.fit) parts.push(`fit=${image.fit}`);
  if (image.aspect !== undefined) parts.push(`ar=${n(image.aspect)}`);
  if (image.behind) parts.push("behind=1");
  return parts.length ? `{${parts.join(",")}}` : "";
}
