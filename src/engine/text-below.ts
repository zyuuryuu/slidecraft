/**
 * text-below.ts — #1325: what was written below a figure is drawn below it. Where a text and its figure stand one above
 * the other (a column that holds both, `arrange: stack`, a wide figure under its text), the text above takes the height
 * it needs, the figure follows, and the rest of the text gets a box of its own under it. Beside each other, nothing changes.
 *
 * The slide is not rewritten: the added box says which paragraphs it draws (`belowOf`), and field-rescue divides the text
 * by it, so the export, the preview and the fit check read one division (R8). Last step of arrangedLayout. Pure (R2).
 */
import type { FigureBlock, Paragraph, SlideIR } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import type { Box } from "./draw-target";
import { CAPTION_H, figureRegions } from "./visual-placement";
import { isBlankParagraphs } from "./placeholder-binding";
import { slideBindingPlan } from "./group-binding";
import { textBelow, textOfFigure } from "./text-above";
import { withCallout } from "./field-rows";
import { extraBody, placeAt } from "./body-split";
import { bodyTextHeightPt } from "./text-fit";
import { insetHeightIn } from "./text-insets";
import { figureAspect, gapUnder } from "./body-figure-fit";
import { tableFit, tableRowHeightsEmu, estimateTableRowHeightsIn, TABLE_CELL } from "./table-layout";
import { isLayoutBlock } from "./layout-block-parse";
import { layoutBlockBasePt, layoutBlockBox, planLayoutBlock, type LayoutBlockPlan } from "./layout-block-paint";
import { barColumns } from "./table-visuals";

const GAPS_IN = [0.14, 0.06]; // between a text and the figure: the usual one, and where room is short
const SLACK_IN = 0.04; // the height estimate of a text may be this much short
const MIN_SHARE = 0.6; // a figure may give up this much of its height at most, else the page stays as it was
const EMU_PER_IN = 914400;
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

const heightOf = (paragraphs: readonly Paragraph[], { style }: PlaceholderInfo) =>
  paragraphs.length === 0 ? 0 : bodyTextHeightPt(paragraphs, style) / 72 + insetHeightIn(style) + SLACK_IN;

/** The figure's box at most `room` high: a table or a ```layout block as high as it is drawn there, a figure of known shape as high as its width allows. */
function figureBox(f: FigureBlock, at: PlaceholderInfo, room: number): PlaceholderInfo["style"] | undefined {
  const style = { ...at.style, h: room };
  if (f.kind === "table") {
    const bars = barColumns(f);
    if (sum(estimateTableRowHeightsIn(f.rows, style.w, 0, TABLE_CELL.fontPt, bars)) > room) return undefined;
    const fit = tableFit(f.rows, { ...style, bars });
    return { ...style, tableFit: fit, h: Math.min(room, sum(tableRowHeightsEmu(f.rows, { ...style, bars }, fit)) / EMU_PER_IN) };
  }
  if (room < at.style.h * MIN_SHARE) return undefined;
  if (f.kind === "code" && isLayoutBlock(f)) {
    const ph = { ...at, style };
    return { ...style, h: Math.min(room, layoutBlockBox(ph).y - style.y + blockHeight(planLayoutBlock(f.content, layoutBlockBox(ph), { basePt: layoutBlockBasePt(ph), checkContrast: false }))) };
  }
  const aspect = figureAspect(f);
  return aspect ? { ...style, h: Math.min(room, style.w / aspect) } : style;
}

/** `layout` with the text below each figure in its place, or the same object. */
export function withTextBelow<L extends Pick<LayoutInfo, "placeholders"> & Partial<Pick<LayoutInfo, "name">>>(slide: SlideIR, layout: L): L {
  const regions = figureRegions(slide, layout.placeholders);
  return regions.reduce((out, { figure, ph }) => {
    const tail = ph ? textBelow(slide, figure) : 0;
    const own = textOfFigure(slide, figure);
    if (!tail || !own || regions.filter((r) => textOfFigure(slide, r.figure) === own && r.figure.placeholderIdx === figure.placeholderIdx).length > 1) return out;
    const named = { ...out, name: out.name ?? "" } as L & LayoutInfo;
    const drawn = new Map(slideBindingPlan(slide, named).assignments.map((a) => [a.placeholder.idx, a.content.content.paragraphs] as const));
    const box = out.placeholders.find((p) => p.idx === ph!.idx)!;
    // The text right above the figure, in the same column.
    const text = out.placeholders.filter((p) => p !== box && !isBlankParagraphs(drawn.get(p.idx) ?? []) && sameColumn(p.style, box.style) && p.style.y + p.style.h <= box.style.y + 0.01)
      .sort((a, b) => b.style.y - a.style.y)[0];
    const written = text && drawn.get(text.idx)!;
    if (!text || written!.length < tail) return out;
    return placed(out, text, box, figure, own.idx === "1" ? withCallout(slide, out, written!) : written!, tail) ?? out;
  }, layout);
}

const blockHeight = (plan: LayoutBlockPlan) => plan.laid.kids[0]?.h ?? 0;
const sameColumn = (a: Box, b: Box) => Math.abs(a.x - b.x) < 0.05 && Math.abs(a.w - b.w) < 0.05;

function placed<L extends Pick<LayoutInfo, "placeholders">>(layout: L, text: PlaceholderInfo, box: PlaceholderInfo, figure: FigureBlock, paragraphs: readonly Paragraph[], tail: number): L | undefined {
  const above = paragraphs.slice(0, -tail);
  const below = paragraphs.slice(-tail);
  if (below[0].ordered && above.some((p) => p.ordered)) return undefined; // one numbered list: a box of its own would count from 1
  const { x, y, w } = text.style;
  const end = box.style.y + box.style.h;
  const head = heightOf(above, text);
  const foot = heightOf(below, text);
  const caption = figure.kind === "image" && figure.alt.trim() ? CAPTION_H : 0;
  for (const gap of GAPS_IN) {
    const top = y + head + (head > 0 ? gapUnder(above, gap) : 0);
    const style = figureBox(figure, box, end - top - caption - gap - foot);
    if (!style) continue;
    const at = top + style.h + caption + gap;
    const rest = { x, y: at, w, h: end - at };
    const figurePh = { ...placeAt({ ...box, style }, { x: style.x, y: top, w: style.w, h: style.h }), resolvedRole: box.resolvedRole };
    const taken = new Set(layout.placeholders.map((p) => p.idx));
    const added = head > 0 ? [{ ...extraBody(text, rest, taken), type: "below", resolvedRole: "other" as const, belowOf: { idx: text.idx, tail } }] : [];
    // resolvedRole: a low box is still the body, whatever its place on the page would say (#855).
    const own = { ...placeAt(text, head > 0 ? { x, y, w, h: head } : rest), resolvedRole: text.resolvedRole ?? ("body" as const) };
    return { ...layout, placeholders: [...layout.placeholders.map((p) => (p === text ? own : p === box ? figurePh : p)), ...added] };
  }
  return undefined;
}
