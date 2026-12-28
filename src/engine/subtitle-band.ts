/**
 * subtitle-band.ts — #1110 / #128: where a subtitle (`> …` under the title) goes on a layout that has no box for it.
 * Company templates often have a title and a body only, so the line under the title used to vanish.
 *
 *  - The slide has a body text or a visual → one line across the TOP of that content. The boxes under it give up
 *    its height, so nothing overlaps (the same way takeaway-band makes room, #973).
 *    Cards and steps have no height to give (a thin label comes first): the gap above them is used if it is empty.
 *  - The slide has nothing else (a cover, a chapter page written without `<!-- section -->`) → the text goes into
 *    the free body box, in that box's own style; without such a box, on a line below the title.
 *
 * The decision rides on the layout of that one slide (`LayoutInfo.subtitleBand`), and field-rescue draws it, so the
 * export, the preview and the diagnostics read one calculation (R8). Binding (ADR-0030) is only observed: a subtitle
 * that has a box, or a slide without one, gets the SAME layout object back → byte-identical. Pure (R2).
 */
import type { ImageRect, PlaceholderContent, SlideIR } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import { fieldSlotOf } from "./field-rows";
import { figureRegions, SLIDE_IN } from "./visual-placement";
import { slideBindingPlan } from "./group-binding";
import { freeSentenceBox, isBlankParagraphs } from "./placeholder-binding";
import { placeholderRole, slideIdxRole } from "./template-catalog";
import { measureLines } from "./title-fit";
import { withShapeXfrm } from "./ooxml-geom";
import { CAPTION_COLOR } from "./image-caption";

/** A line of its own above the content, or the idx of the free box the text goes into. */
export type SubtitleBand =
  | { content: PlaceholderContent; rect: ImageRect; fontPt: number; color: string }
  | { content: PlaceholderContent; phIdx: string };

const MIN_PT = 12;
const MAX_PT = 20;
const DEFAULT_PT = 18;
const LINE_HEIGHT = 1.2;
const INSET_IN = 0.1; // the inner margin of a text box
const CARD_GAP_IN = 0.05; // at least, line ↔ card
const GAP_IN = 0.14; // band ↔ content
const MAX_SHARE = 0.4; // of a box that is cut; beyond that the subtitle stays reported as lost
const GAP_PT = 14; // in the gap above cards
const LOWEST = 0.92; // of the slide height: the footer band starts there
const EMU_PER_IN = 914400;

const overlaps = (a: ImageRect, b: ImageRect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** `layout` with a place for the slide's box-less subtitle, or the same object. */
export function withSubtitleBand<L extends Pick<LayoutInfo, "placeholders" | "subtitleBand">>(slide: SlideIR, layout: L): L {
  const phs = layout.placeholders;
  const cover = phs.some((p) => p.type.toLowerCase().includes("ctrtitle"));
  const content = slide.placeholders.find((c) => slideIdxRole(c.idx, cover) === "subtitle" && !isBlankParagraphs(c.paragraphs));
  if (!content) return layout;
  const full = layout as unknown as LayoutInfo; // binding reads the placeholders only
  const plan = slideBindingPlan(slide, full);
  if (!plan.unbound.some((u) => u.content === content)) return layout;
  const bound = new Map(plan.assignments.map((a) => [a.placeholder.idx, a.content.content] as const));

  const regions = figureRegions(slide, phs);
  const isMeta = (c: PlaceholderContent) => slide.placeholders.includes(c) && !["body", "other"].includes(slideIdxRole(c.idx, cover));
  const texts = phs.filter((p) => { const c = bound.get(p.idx); return !!c && !isMeta(c) && !fieldSlotOf(p) && !isBlankParagraphs(c.paragraphs); });
  const heightAt = (pt: number, w: number) => measureLines(content.paragraphs, { w, h: 0 }, pt).lines * (pt / 72) * LINE_HEIGHT;
  const clampPt = (pt: number | undefined) => Math.min(MAX_PT, Math.max(MIN_PT, pt || DEFAULT_PT));

  /** A line on the free page under the title, past the template's own rule, if it ends above `limit`. */
  const title = phs.find((p) => placeholderRole(p) === "title" && bound.has(p.idx))?.style;
  const onTitlesPage = (fontPt: number, limit: number): L | undefined => {
    if (!title) return undefined;
    const w = title.w - 2 * INSET_IN;
    const rect = { x: title.x + INSET_IN, y: title.y + title.h + GAP_IN / 2, w, h: heightAt(fontPt, w) };
    for (let hit = obstacle(full, bound, rect); hit; hit = obstacle(full, bound, rect)) rect.y = hit.y + hit.h + GAP_IN / 2;
    return rect.y + rect.h > limit ? undefined : { ...layout, subtitleBand: { content, rect, fontPt, color: title.fontColor || CAPTION_COLOR } };
  };

  if (texts.length === 0 && regions.length === 0) {
    // The bundled chapter layouts keep their description box at a meta idx (11), so it is known by its name.
    const free = freeSentenceBox(phs, bound) ?? phs.find((p) => /^Description\b/.test(p.name) && !bound.has(p.idx));
    if (free) return { ...layout, subtitleBand: { content, phIdx: free.idx } };
    return onTitlesPage(clampPt((title?.fontSize ?? 0) / 2), SLIDE_IN.h * LOWEST) ?? layout;
  }
  const boxes = [...new Set([...texts, ...regions.flatMap((r) => (r.ph ? [r.ph] : []))])];
  if (cover || boxes.length === 0) return layout;

  const st = boxes.map((p) => p.style);
  const x = Math.min(...st.map((b) => b.x)) + INSET_IN; // in line with the text of the boxes and the title
  const y = Math.min(...st.map((b) => b.y));
  const w = Math.max(...st.map((b) => b.x + b.w)) - INSET_IN - x;
  const top = st.find((b) => b.y === y)!;
  const fontPt = clampPt(top.fontSize);
  const rect = { x, y, w, h: heightAt(fontPt, w) };
  const bottom = y + rect.h + GAP_IN;

  const cut = boxes.filter((p) => p.style.y < bottom);
  const tooTight = cut.some((p) => bottom - p.style.y > p.style.h * MAX_SHARE);
  // An image the author placed by hand, or a title / label at the side, does not move: the line must not run under it.
  const others = phs.filter((p) => bound.has(p.idx) && !boxes.includes(p)).map((p) => p.style);
  const fixed = regions.flatMap((r) => (r.figure.kind === "image" && r.figure.rect ? [r.figure.rect] : []));
  if (tooTight || [...others, ...fixed].some((b) => overlaps(b, rect))) {
    // Cards, steps and KPI tiles start with a thin label box that has no height to give: use the gap above them.
    const cards = (full.decorations ?? []).filter((d) => !isBackdrop(d) && st.some((b) => overlaps(d, b)));
    const above = Math.min(y, ...cards.map((d) => d.y), ...fixed.map((b) => b.y));
    return onTitlesPage(Math.min(fontPt, GAP_PT), above - CARD_GAP_IN) ?? layout;
  }

  const lowered = (p: PlaceholderInfo): PlaceholderInfo => {
    const box = { x: p.style.x, y: bottom, w: p.style.w, h: p.style.y + p.style.h - bottom };
    const emu = (inches: number) => Math.round(inches * EMU_PER_IN);
    return { ...p, style: { ...p.style, ...box }, shapeXml: withShapeXfrm(p.shapeXml, { x: emu(box.x), y: emu(box.y), cx: emu(box.w), cy: emu(box.h) }) };
  };
  return { ...layout, placeholders: phs.map((p) => (cut.includes(p) ? lowered(p) : p)), subtitleBand: { content, rect, fontPt, color: top.fontColor || CAPTION_COLOR } };
}

/** A shape that is the page itself, or a full-width band: it lies behind the text. */
const isBackdrop = (d: ImageRect) => d.w >= SLIDE_IN.w * 0.95 && d.h >= SLIDE_IN.h * 0.5;
/** What is already drawn where `rect` would go: a filled box, or the template's own shape, picture or text. */
function obstacle(layout: LayoutInfo, bound: ReadonlyMap<string, unknown>, rect: ImageRect): ImageRect | undefined {
  return [
    ...layout.placeholders.filter((p) => bound.has(p.idx)).map((p) => p.style),
    ...(layout.decorations ?? []).filter((d) => !isBackdrop(d)),
    ...(layout.images ?? []),
    ...(layout.staticTexts ?? []).map((t) => t.style),
  ].find((b) => overlaps(b, rect));
}
