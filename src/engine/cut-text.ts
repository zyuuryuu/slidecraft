/**
 * cut-text.ts — the slides whose text runs past the bottom of the page.
 *
 * No slide is split automatically (ADR-0053), so text that does not fit runs on below its box. The PPTX keeps it, but
 * the preview, PDF, PNG and HTML end at the page's edge, and the last lines are not there to read. Text that leaves its
 * box and still lands on the page is NOT reported here: it can be read (body-overflow / body-box-overflow speak of it).
 *
 * Reads the slide as the export draws it (same layout, arrangement, binding and occupancy, R8) and the same height
 * estimates the overflow rules use. Pure logic (R2).
 */
import type { DeckIR } from "./slide-schema";
import type { LayoutCatalog } from "./template-catalog";
import { autoSelectLayout, type LayoutInfo, type PlaceholderInfo, type TemplateData } from "./template-loader";
import { materializeDerivedSlides } from "./deck-sections";
import { drawnSlide } from "./group-draw";
import { arrangedLayout } from "./body-arrange-layout";
import { slideBindingPlan } from "./group-binding";
import { isBlankParagraphs } from "./placeholder-binding";
import { figureRegions, visualOccupancy } from "./visual-placement";
import { barColumns } from "./table-visuals";
import { isLayoutBlock } from "./layout-block-parse";
import { bodyTextHeightPt } from "./text-fit";
import { tableRowHeightsEmu } from "./table-layout";
import { DEFAULT_INSETS } from "./text-insets";
import { SLIDE_H } from "./layout-engine";

const EMU_PER_IN = 914400;
const CODE_LINE_EM = 1.35; // SlidePreview's code box
/** Less than this much of a line past the edge is within the estimate's error, and mostly the space under the letters. */
const SPARE_LINES = 0.5;

/** Where text of `height` inches ends inside a box, by the box's vertical alignment. */
function textBottom(ph: PlaceholderInfo, height: number): number {
  const { y, h, insets = DEFAULT_INSETS } = ph.style;
  if (ph.anchor === "b") return y + h - insets.b;
  if (ph.anchor === "ctr") return y + insets.t + (h - insets.t - insets.b + height) / 2;
  return y + insets.t + height;
}

function isCut(slide: DeckIR["slides"][number], layout: LayoutInfo, pageH: number): boolean {
  const past = (bottom: number, linePt: number) => bottom > pageH + (SPARE_LINES * linePt) / 72;
  const occupied = visualOccupancy(slide, layout.placeholders);
  const text = slideBindingPlan(slide, layout).assignments.some(({ placeholder, content }) => {
    const ph = layout.placeholders.find((p) => p.idx === placeholder.idx);
    const { paragraphs } = content.content;
    if (!ph || placeholder.role !== "body" || occupied.has(ph.idx) || isBlankParagraphs(paragraphs)) return false;
    return past(textBottom(ph, bodyTextHeightPt(paragraphs, ph.style) / 72), ph.style.fontSize);
  });
  return text || figureRegions(slide, layout.placeholders).some(({ figure, ph }) => {
    if (!ph) return false;
    if (figure.kind === "table") {
      const rows = tableRowHeightsEmu(figure.rows, { ...ph.style, bars: barColumns(figure) });
      return past(ph.style.y + rows.reduce((a, b) => a + b, 0) / EMU_PER_IN, ph.style.fontSize);
    }
    if (figure.kind !== "code" || isLayoutBlock(figure)) return false;
    const lines = figure.content.replace(/\n+$/, "").split("\n").length;
    return past(textBottom({ ...ph, anchor: undefined }, (lines * ph.style.fontSize * CODE_LINE_EM) / 72), ph.style.fontSize);
  });
}

/** Indexes (0-based) of the slides whose text is cut off by the bottom of the page in PDF, PNG and HTML. */
export function cutTextSlides(deck: DeckIR, template: TemplateData, catalog: LayoutCatalog): number[] {
  const byName = new Map(template.layouts.map((l) => [l.name, l] as const));
  const pageH = template.slideSize?.h ?? SLIDE_H;
  return materializeDerivedSlides(deck, catalog).slides.flatMap((stored, i) => {
    const resolved = byName.get(autoSelectLayout(stored, i, deck.slides.length, catalog));
    if (!resolved) return [];
    const slide = drawnSlide(stored, resolved);
    return isCut(slide, arrangedLayout(slide, resolved), pageH) ? [i] : [];
  });
}
