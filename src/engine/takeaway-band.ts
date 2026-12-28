/**
 * takeaway-band.ts — #973: where a `Takeaway:` row goes on a slide that has only visuals (table / figure /
 * image / code) when the layout has no slot for it. With body text the row is merged into the body
 * (field-rescue, body-head); without any, it used to vanish while a `Source:` row was still drawn.
 *
 * The row becomes a bold line across the TOP of the visuals' area — the place body-head gives it — and every
 * visual box under that line gives up its height, so the two never overlap. The layout is rewritten for that
 * slide only (body-arrange-layout.arrangedLayout, the one lookup export / preview / diagnostics share), and
 * the band's box rides on it (`LayoutInfo.takeawayBand`) for planFieldRescue to draw: one calculation (R8).
 *
 * Any other slide gets the SAME layout object back → byte-identical. Pure (R2).
 */
import type { ImageRect, SlideIR } from "./slide-schema";
import type { LayoutInfo } from "./template-loader";
import { fieldSlotOf } from "./field-rows";
import { placeholderRole } from "./template-catalog";
import { figureRegions } from "./visual-placement";
import { lineOverColumns } from "./takeaway-columns";
import { measureLines } from "./title-fit";
import { contrastRatio } from "./contrast";
import { layoutBlockBox } from "./layout-block-paint";
import { isLayoutBlock } from "./layout-block-parse";
import { withShapeXfrm } from "./ooxml-geom";
import { CAPTION_COLOR } from "./image-caption";

export interface TakeawayBand {
  rect: ImageRect;
  fontPt: number;
  color: string;
}

const MIN_PT = 14;
const MAX_PT = 24;
const DEFAULT_PT = 18;
const LINE_HEIGHT = 1.2;
const GAP_IN = 0.2; // band ↔ visual
const MAX_SHARE = 0.4; // of the shortest visual box it is cut from; beyond that the row stays reported as lost
const EMU_PER_IN = 914400;

const textOf = (c: SlideIR["placeholders"][number]) => c.paragraphs.map((p) => p.segments.map((s) => s.text).join("")).join("").trim();
const overlaps = (a: ImageRect, b: ImageRect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const UNDER_TITLE_PT = 16; // the conclusion of the slide: never as small as a subtitle

/** Several text columns: merged into the first one, the row would read as that column's own content. It goes under
 *  cards that grow with their text, else where the slide's unused subtitle would be when it fits there, else across the
 *  columns (takeaway-columns.ts, #1266). */
function overColumns<L extends Pick<LayoutInfo, "placeholders" | "takeawayBand">>(slide: SlideIR, layout: L, row: SlideIR["placeholders"][number]): L {
  const phs = layout.placeholders;
  if (phs.some((p) => fieldSlotOf(p) === "callout" || p.type.toLowerCase().includes("ctrtitle"))) return layout;
  // Under cards that grow with their text the line has the same place with or without a subtitle.
  const line = lineOverColumns(slide, layout, row.paragraphs);
  const across = line && { ...layout, placeholders: line.placeholders, takeawayBand: { rect: line.rect, fontPt: line.fontPt, color: titleInk(phs, line.ink || CAPTION_COLOR) } };
  if (line?.underPanels) return across!;
  const sub = phs.find((p) => placeholderRole(p) === "subtitle");
  if (sub && !slide.placeholders.some((c) => c.idx === "16" && textOf(c))) {
    const { x, y, w, h } = sub.style;
    const fontPt = Math.max(UNDER_TITLE_PT, sub.style.fontSize);
    const need = measureLines(row.paragraphs, { w, h: 0 }, fontPt).lines * (fontPt / 72) * LINE_HEIGHT;
    if (need <= h + 0.05) return { ...layout, takeawayBand: { rect: { x, y, w, h: need }, fontPt, color: sub.style.fontColor || CAPTION_COLOR } };
  }
  return across ?? layout;
}

/** The conclusion takes the title's colour, as the page's second headline. `body` is the colour that reads on the content
 *  area: a title far from it (white, on a band of its own) would not, so the line then keeps the body's. */
function titleInk(phs: LayoutInfo["placeholders"], body: string): string {
  const title = phs.find((p) => placeholderRole(p) === "title")?.style.fontColor;
  return title && contrastRatio(title, body) < 4 ? title : body;
}

/** `layout` with room for the slide's slot-less Takeaway above its visuals, or the same object. */
export function withTakeawayBand<L extends Pick<LayoutInfo, "placeholders" | "takeawayBand">>(slide: SlideIR, layout: L): L {
  const row = slide.placeholders.find((c) => c.idx === "callout" && textOf(c));
  if (!row) return layout;
  const phs = layout.placeholders;
  const texts = slide.placeholders.filter((c) => /^[1-9]$/.test(c.idx) && textOf(c)).length;
  if (texts > 1) return overColumns(slide, layout, row);
  if (texts === 1) return layout;
  if (phs.some((p) => fieldSlotOf(p) === "callout" || p.type.toLowerCase().includes("ctrtitle"))) return layout;

  const regions = figureRegions(slide, phs).filter((r) => r.ph);
  if (regions.length === 0) return layout;
  const boxes = regions.map((r) => r.ph!.style);
  // #1224: over cards, the line starts where the cards do; a figure or table fills its box.
  const drawn = regions.map((r) => (r.figure.kind === "code" && isLayoutBlock(r.figure) ? layoutBlockBox(r.ph!) : r.ph!.style));
  const x = Math.min(...drawn.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const w = Math.max(...drawn.map((b) => b.x + b.w)) - x;
  const fontPt = Math.min(MAX_PT, Math.max(MIN_PT, boxes[0].fontSize || DEFAULT_PT));
  const h = measureLines(row.paragraphs, { w, h: 0 }, fontPt).lines * (fontPt / 72) * LINE_HEIGHT;
  const rect = { x, y, w, h };
  const bottom = y + h + GAP_IN;

  const cut = new Set(regions.filter((r) => r.ph!.style.y < bottom).map((r) => r.ph!.idx));
  const tooTight = regions.some((r) => cut.has(r.ph!.idx) && bottom - r.ph!.style.y > r.ph!.style.h * MAX_SHARE);
  // An image the author placed by hand does not move with its box, so the band must not run under it.
  const covered = regions.some((r) => r.figure.kind === "image" && r.figure.rect && overlaps(r.figure.rect, rect));
  if (tooTight || covered) return layout;

  const placeholders = phs.map((p) => {
    if (!cut.has(p.idx)) return p;
    const box = { x: p.style.x, y: bottom, w: p.style.w, h: p.style.y + p.style.h - bottom };
    const emu = (inches: number) => Math.round(inches * EMU_PER_IN);
    return { ...p, style: { ...p.style, ...box }, shapeXml: withShapeXfrm(p.shapeXml, { x: emu(box.x), y: emu(box.y), cx: emu(box.w), cy: emu(box.h) }) };
  });
  return { ...layout, placeholders, takeawayBand: { rect, fontPt, color: titleInk(phs, boxes[0].fontColor || CAPTION_COLOR) } };
}
