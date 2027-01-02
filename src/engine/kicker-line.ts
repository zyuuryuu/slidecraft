/**
 * kicker-line.ts — #1335: a `Kicker:` row (the chapter's name above the title) on a layout that has no box for it. A page
 * with a source, two columns or a table takes another layout than the one with the Kicker box, and the row used to vanish.
 *
 *  - It is a small line right above the first line of the title, on the title's own edge. A title that stands at the bottom
 *    or in the middle of its box leaves that room inside the box.
 *  - A line, logo or text of the template that stands there is passed: the row goes above it.
 *  - No room up to the page's edge → undefined; the row stays reported as lost.
 *  - The look is that of the template's own Kicker box, when it has one (kicker-place.ts).
 *
 * field-rescue plans it for the export, the preview and the diagnostics, and top-strip.ts keeps clear of it (R8). Pure (R2).
 */
import type { PlaceholderContent } from "./slide-schema";
import type { LayoutInfo } from "./template-loader";
import type { FieldNote } from "./field-rescue";
import type { Box } from "./draw-target";
import { estTextWidth, wrapToWidth } from "./draw-target";
import { contrastRatio } from "./contrast";
import { figureBackdrop } from "./figure-backdrop";
import { layoutBlockBox } from "./layout-block-paint";
import { placeholderRole } from "./template-catalog";
import { DEFAULT_INSETS } from "./text-insets";
import { fitTitle, LINE_HEIGHT } from "./title-fit";
import { CAPTION_COLOR } from "./image-caption";

const DEFAULT_PT = 13;
/** Down to this size (as the source note) to fit the room. */
const MIN_PT = 11;
const MAX_LINES = 2;
const GAP_IN = 0.02;
/** Above a line or logo of the template. */
const CLEAR_IN = 0.1;
/** The page's edge. */
const TOP_IN = 0.06;
/** Farther from the title than this, the line does not read as the title's. */
const FAR_IN = 0.9;
/** Another app may set the line this much wider; it must not wrap there. */
const SPARE = 1.12;
/** The contrast small bold text needs at least (as the template's own accents are held to). */
const MIN_CONTRAST = 3;

const meets = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const holds = (a: Box, b: Box) => a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h;

/** The row `text` above the title of a slide drawn on `layout`, or undefined when there is no room. */
export function kickerLine(text: string, layout: LayoutInfo, bound: ReadonlyMap<string, PlaceholderContent>): FieldNote | undefined {
  const title = layout.placeholders.find((p) => placeholderRole(p) === "title" && bound.has(p.idx));
  if (!title || !(title.style.w > 0) || !text) return undefined;
  const s = title.style, { t, b } = s.insets ?? DEFAULT_INSETS;
  const fit = fitTitle(bound.get(title.idx)!.paragraphs, s);
  const textH = (Math.max(1, fit.lines) * fit.fontPt * LINE_HEIGHT) / 72;
  const top = title.anchor === "b" ? s.y + s.h - b - textH : title.anchor === "ctr" ? s.y + t + (s.h - t - b - textH) / 2 : s.y + t;
  const edge = layoutBlockBox(title);
  const { look, page } = layout.kickerPlace ?? {};

  // What is drawn on the page already. A panel under both the title and the line is their background, not in the way.
  const firstLine: Box = { x: edge.x, y: top, w: 0.1, h: 0.1 };
  const taken: readonly Box[] = [
    ...layout.placeholders.filter((p) => p !== title && p.style.w > 0 && (bound.has(p.idx) || ["footer", "slideNumber", "date"].includes(placeholderRole(p)))).map((p) => p.style),
    ...layout.decorations, ...layout.images, ...layout.staticTexts.map((x) => x.style),
    ...(page ? [...page.masterDecorations, ...page.masterImages, ...page.masterStaticTexts.map((x) => x.style)] : []),
  ];
  const placed = (pt: number): Box | undefined => {
    const lines = wrapToWidth(text, edge.w * 72, pt);
    if (lines.length > MAX_LINES) return undefined;
    const w = Math.min(edge.w, (Math.max(...lines.map((l) => estTextWidth(l, pt))) / 72) * SPARE), h = (lines.length * pt * LINE_HEIGHT) / 72;
    const x = s.align === "ctr" ? edge.x + (edge.w - w) / 2 : s.align === "r" ? edge.x + edge.w - w : edge.x;
    const box = { x, y: top - GAP_IN - h, w, h };
    const hit = () => taken.find((d) => meets(d, box) && !(holds(d, box) && holds(d, firstLine)));
    for (let d = hit(); d && box.y >= TOP_IN; d = hit()) box.y = d.y - CLEAR_IN - h;
    return box.y >= TOP_IN && top - box.y - h <= FAR_IN ? box : undefined;
  };
  const base = Math.max(MIN_PT, look?.fontPt ?? Math.min(DEFAULT_PT, fit.fontPt));
  for (let pt = base; ; pt = Math.max(MIN_PT, pt - 1)) {
    const rect = placed(pt);
    if (!rect) {
      if (pt <= MIN_PT) return undefined;
      continue;
    }
    const backdrop = page && figureBackdrop(page, layout, rect);
    const { tx1 = CAPTION_COLOR, bg1 = "FFFFFF" } = page?.themeColors ?? {};
    const own = s.fontColor || CAPTION_COLOR;
    const reads = (c: string) => contrastRatio(c, backdrop!) >= MIN_CONTRAST;
    const color = !backdrop ? own : ([...(look ? [look.color] : []), own].find(reads) ?? (contrastRatio(bg1, backdrop) > contrastRatio(tx1, backdrop) ? bg1 : tx1));
    return { text, rect, fontPt: pt, color, bold: look?.bold ?? true, ...(s.align === "ctr" || s.align === "r" ? { align: s.align } : {}), ...(rect.h > (pt * LINE_HEIGHT * 1.5) / 72 ? { wrap: true } : {}) };
  }
}
