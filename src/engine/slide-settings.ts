/**
 * slide-settings.ts — #992: the slide-level settings of the form (arrange, chapter start, statement / quote,
 * notes): how each one changes the SlideIR, and when a choice would have no effect on this slide.
 *
 * A changed slide must equal what its own Markdown reads back as, so a setting only moves its own line. That
 * needs care in one place: a quote keeps its "— 誰か" line as separate content (idx 2, slide-markers), so
 * switching to / from quote moves that line. Whether a choice works is never judged here: it is asked of
 * what the export uses (arrangeSkip, markerLayoutMissingHint, autoSelectLayout — R8). Pure (R2).
 */
import type { Paragraph, SlideIR } from "./slide-schema";
import type { LayoutCatalog } from "./template-catalog";
import { autoSelectLayout, type LayoutInfo } from "./template-loader";
import { arrangeSkip, columnWidthSkip, type ArrangeSkip } from "./body-arrange-layout";
import { writtenShares, type WidthSkip } from "./column-widths";
import { columnOrdinals } from "./figure-placement";
import { drawnSlide } from "./group-draw";
import { COL_WIDTH_MAX, COL_WIDTH_MIN, columnWidthsField } from "./md-separators";
import { fieldRowLines, serializeParagraphs } from "./md-serializer-shared";
import { slideFigures } from "./slide-figures";
import { hasText } from "./slide-roles";
import { isGroupedSlide, slideMarker, splitQuoteAttribution, type ArrangeKind, type SlideMarkerKind } from "./slide-markers";
import { markerLayoutMissingHint } from "./slide-marker-hint";
import { textToParagraphs } from "./field-text";

/** Where the slide sits, so a choice can be tried on the layout it would really get. */
export interface SlideContext {
  slideIndex: number;
  totalSlides: number;
  catalog?: LayoutCatalog;
  layouts?: readonly LayoutInfo[];
  /** TemplateData.themeColors, for the colours a section offers. */
  themeColors?: Record<string, string>;
}

export type ArrangeBlock = ArrangeSkip | { code: "group" };
export type StyleBlock = "group" | "columns" | "figure" | "pinned" | "noLayout";

function without<K extends keyof SlideIR>(slide: SlideIR, key: K): SlideIR {
  const next = { ...slide };
  delete next[key];
  return next;
}

/** An arranged slide is not written in columns, so it has no column widths either. */
export function setArrange(slide: SlideIR, arrange: ArrangeKind | undefined): SlideIR {
  return arrange ? { ...without(slide, "columnWidths"), arrange } : without(slide, "arrange");
}

/** How many columns can be given a width: 0 = the slide is not in columns, or its kind has widths of its own. */
export function widthColumns(slide: SlideIR): number {
  if (isGroupedSlide(slide) || slideMarker(slide)) return 0;
  const count = Math.max(slide.columnWidths?.length ?? 0, ...columnOrdinals(slide));
  return count > 1 || slide.columnWidths ? count : 0;
}

/** What a width field holds: undefined = not a width; null = left to the app. Full-width digits and a % are fine. */
export function readColumnWidth(text: string): number | null | undefined {
  const t = text.normalize("NFKC").trim().replace(/\s*%$/, "");
  if (t === "") return null;
  const n = /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
  return n >= COL_WIDTH_MIN && n <= COL_WIDTH_MAX ? n : undefined;
}

/** Column `n`'s width (1-based), written on its `<!-- col width=40% -->`. */
export function setColumnWidth(slide: SlideIR, n: number, width: number | null): SlideIR {
  const widths = Array.from({ length: Math.max(n, slide.columnWidths?.length ?? 0) }, (_, i) => (i === n - 1 ? width : slide.columnWidths?.[i] ?? null));
  return { ...without(without(slide, "columnWidths"), "arrange"), ...columnWidthsField(widths) };
}

/** The width (%) each column gets, as drawn. undefined = the app decides them. */
export function columnPercents(slide: SlideIR): number[] | undefined {
  const count = widthColumns(slide);
  return slide.columnWidths && count > 0
    ? writtenShares(Array.from({ length: count }, (_, i) => slide.columnWidths![i] ?? null)).map((s) => Math.round(s * 100))
    : undefined;
}

/** Why a width would do nothing on this slide. */
export function widthBlock(slide: SlideIR, ctx?: SlideContext): WidthSkip | undefined {
  const tried = slide.columnWidths ? slide : setColumnWidth(slide, 1, 50);
  const layout = layoutFor(tried, ctx);
  return layout && columnWidthSkip(drawnSlide(tried, layout), layout);
}

export function setSectionBreak(slide: SlideIR, on: boolean): SlideIR {
  return on ? { ...slide, sectionBreak: true } : without(slide, "sectionBreak");
}

/** Blank text removes the notes (and their marker line). */
export function setNotes(slide: SlideIR, text: string): SlideIR {
  return text.trim() ? { ...slide, notes: textToParagraphs(text) } : without(slide, "notes");
}

/** Normal (undefined) / one big statement / quote. */
export function setSlideStyle(slide: SlideIR, style: SlideMarkerKind | undefined): SlideIR {
  const from = slideMarker(slide);
  if (from === style) return slide;
  let placeholders = slide.placeholders;
  if (from === "quote") placeholders = joinAttribution(placeholders);
  if (style === "quote" && attributionIsLast(slide)) placeholders = splitAttribution(placeholders);
  const next = { ...slide, placeholders };
  return style ? { ...next, groupKind: style } : without(next, "groupKind");
}

const paragraphsAt = (placeholders: SlideIR["placeholders"], idx: string): Paragraph[] => placeholders.find((p) => p.idx === idx)?.paragraphs ?? [];

function withBody(placeholders: SlideIR["placeholders"], body: Paragraph[], attribution: Paragraph[]): SlideIR["placeholders"] {
  return [
    ...placeholders.filter((p) => p.idx !== "1" && p.idx !== "2"),
    ...(body.length ? [{ idx: "1", paragraphs: body }] : []),
    ...(attribution.length ? [{ idx: "2", paragraphs: attribution }] : []),
  ];
}

/** The quote's "— 誰か" goes back under the text, after the blank line the serializer writes between them. */
function joinAttribution(placeholders: SlideIR["placeholders"]): SlideIR["placeholders"] {
  const attribution = paragraphsAt(placeholders, "2");
  if (!attribution.length) return placeholders;
  const body = paragraphsAt(placeholders, "1");
  return withBody(placeholders, [...body, ...(body.length ? [{ segments: [{ text: "" }] }] : []), ...attribution], []);
}

/** The parser takes the slide's LAST line as the attribution, so the body's last line is it only when nothing
 *  is written below the body. On a cover (title namespace, idx 0) idx 1 is the subtitle, not a body. */
function attributionIsLast(slide: SlideIR): boolean {
  return slideFigures(slide).length === 0 && !slide.image?.behind && fieldRowLines(slide).length === 0 && !slide.placeholders.some((p) => p.idx === "0");
}

function splitAttribution(placeholders: SlideIR["placeholders"]): SlideIR["placeholders"] {
  const all = paragraphsAt(placeholders, "1");
  // One line per paragraph, so the split's line count is a paragraph count.
  const { content, attribution } = splitQuoteAttribution(serializeParagraphs(all).split("\n"));
  if (attribution === undefined) return placeholders;
  const body = all.slice(0, content.length);
  while (body.length && !hasText({ idx: "1", paragraphs: body.slice(-1) })) body.pop();
  return withBody(placeholders, body, [all[content.length]]);
}

/** The layout `slide` resolves to, before it is arranged. undefined = no template to ask. */
function layoutFor(slide: SlideIR, ctx: SlideContext | undefined): LayoutInfo | undefined {
  if (!ctx?.catalog || !ctx.layouts) return undefined;
  const name = autoSelectLayout(slide, ctx.slideIndex, ctx.totalSlides, ctx.catalog);
  return ctx.layouts.find((l) => l.name === name);
}

/** Why arranging would do nothing on this slide, tried on the layout it would then get. */
export function arrangeBlock(slide: SlideIR, arrange: ArrangeKind, ctx?: SlideContext): ArrangeBlock | undefined {
  if (isGroupedSlide(slide)) return { code: "group" }; // the reader ignores the marker on card / step / … slides
  const tried = setArrange(slide, arrange);
  return arrangeSkip(tried, layoutFor(tried, ctx));
}

/** Why the statement / quote style would do nothing on this slide. */
export function styleBlock(slide: SlideIR, style: SlideMarkerKind, ctx?: SlideContext): StyleBlock | undefined {
  if (isGroupedSlide(slide)) return "group";
  if (slideMarker(slide) !== "quote" && slide.placeholders.some((p) => /^[2-9]$/.test(p.idx) && hasText(p))) return "columns";
  if (slideFigures(slide).length > 0) return "figure"; // those layouts have a box for the text only: the visual would be left out
  if (!ctx?.catalog?.length) return undefined;
  const tried = setSlideStyle(slide, style);
  const resolved = autoSelectLayout(tried, ctx.slideIndex, ctx.totalSlides, ctx.catalog);
  // A layout picked by hand wins over the marker.
  if (resolved === slide.layout) return ctx.catalog.find((e) => e.name === resolved)?.role === style ? undefined : "pinned";
  return markerLayoutMissingHint(tried, ctx.slideIndex, ctx.totalSlides, ctx.catalog) ? "noLayout" : undefined;
}
