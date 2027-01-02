/**
 * column-figures.ts — #1140: a visual written in a column (`<!-- before -->` / `<!-- compare -->` / `<!-- card -->` / `<!-- col -->` …)
 * is drawn in THAT column. Counting the layout's body boxes from the left (visual-placement.nthBody) is not enough: a
 * compare layout has a heading box and a body box per column, so the 2nd visual landed in the 1st column's body.
 *
 * How: the layout is rewritten for this slide only (body-arrange-layout.arrangedLayout, the one lookup the export, the
 * preview and the diagnostics share). The box a visual takes is marked `figureOf` = its ordinal, which figureRegions reads.
 *   - A layout made of repeated columns: the column's largest text box (an image prefers the column's picture frame).
 *   - Text and a visual in one column: that box is split, the text above and the visual below (body-figure-fit).
 * Any other slide gets the SAME layout object back → byte-identical output. Pure (R2).
 */
import type { SlideIR, PlaceholderContent } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import { columnOrdinals, placedFigures, slideArrange, type PlacedFigure } from "./figure-placement";
import { isGroupedSlide } from "./slide-markers";
import { detectGroups, type GroupSlot } from "./group-layout";
import { slideBindingPlan } from "./group-binding";
import { isBlankParagraphs } from "./placeholder-binding";
import { bodyPlaceholders, imagePlaceholder, nthBody } from "./visual-placement";
import { fitTextAndFigure } from "./body-figure-fit";
import { splitBody } from "./body-split";
import type { Box } from "./draw-target";
import { isLayoutBlock } from "./layout-block-parse";

/** Code text fills a text box as it is; every other visual, a ```layout block too (#1327), needs a box of its own. */
const needsBox = ({ figure: f }: PlacedFigure) => f.kind !== "code" || isLayoutBlock(f);
const boxOf = ({ x, y, w, h }: Box): Box => ({ x, y, w, h });
const area = (p: PlaceholderInfo) => p.style.w * p.style.h;

/** The box of a column that a visual takes: a picture frame for an image, else the largest text box. */
function visualSlot(slots: readonly GroupSlot[], phs: readonly PlaceholderInfo[], image: boolean): PlaceholderInfo | undefined {
  const boxes = (picture: boolean) =>
    slots.filter((s) => s.role !== "chrome" && (s.role === "picture") === picture).flatMap((s) => phs.find((p) => p.idx === s.phIdx) ?? []);
  const frame = image ? boxes(true)[0] : undefined;
  return frame ?? boxes(false).sort((a, b) => area(b) - area(a))[0];
}

/** `box` given to the visual `p`: split when the column's text is drawn there too, else taken whole. */
function give<L extends Pick<LayoutInfo, "placeholders">>(layout: L, box: PlaceholderInfo, p: PlacedFigure, text: PlaceholderContent | undefined): L {
  const shared = text && !isBlankParagraphs(text.paragraphs) && needsBox(p) && box.style.w > 0 && box.style.h > 0;
  if (!shared) return { ...layout, placeholders: layout.placeholders.map((ph) => (ph === box ? { ...ph, figureOf: p.ordinal } : ph)) };
  // An image the author placed by hand (`rect`) does not follow its box, so the text keeps all of it.
  const byHand = p.figure.kind === "image" && p.figure.rect;
  const fit = byHand ? { text: box.style, figure: box.style } : fitTextAndFigure(box, text.paragraphs, p.figure, "stack");
  const split = splitBody(layout, box, boxOf(fit.text), boxOf(fit.figure));
  // The added box is not one more body: the other columns' visuals and the column detection must not count it.
  const placeholders = split.placeholders.map((ph, i) =>
    i === split.placeholders.length - 1 ? { ...ph, type: "figure", resolvedRole: "other" as const, figureOf: p.ordinal } : ph);
  return { ...split, placeholders };
}

/** `layout` with a box in the right column for each visual of a slide written in columns, or the same object. */
export function withColumnFigures<L extends Pick<LayoutInfo, "placeholders"> & Partial<Pick<LayoutInfo, "name">>>(slide: SlideIR, layout: L): L {
  const placed = placedFigures(slide);
  if (placed.length === 0 || slideArrange(slide)) return layout;
  const named = { ...layout, name: layout.name ?? "" } as L & LayoutInfo;
  const texts = new Map(slideBindingPlan(slide, named).assignments.map((a) => [a.placeholder.idx, a.content.content] as const));
  const shape = isGroupedSlide(slide) ? detectGroups(named) : null;
  if (shape) {
    const ordinals = columnOrdinals(slide);
    return placed.reduce((out, p) => {
      const column = shape.groups[ordinals.indexOf(Number(p.ordinal))];
      const box = column && visualSlot(column, out.placeholders, p.figure.kind === "image");
      return box ? give(out, box, p, texts.get(box.idx)) : out;
    }, layout);
  }
  // Plain columns: the Nth body already is the Nth column. Only a box that would hold text as well has to be shared; then
  // every visual's box is marked, so that figureRegions finds them all the same way.
  const bodies = bodyPlaceholders(layout.placeholders);
  const boxes = placed.map((p) => (p.figure.kind === "image" ? imagePlaceholder(layout.placeholders, p.ordinal) : nthBody(bodies, p.ordinal)));
  const holdsText = (box: PlaceholderInfo | undefined) => !!box && !isBlankParagraphs(texts.get(box.idx)?.paragraphs ?? []);
  if (!placed.some((p, i) => needsBox(p) && holdsText(boxes[i]))) return layout;
  return placed.reduce((out, p, i) => {
    const box = boxes[i];
    return box && out.placeholders.includes(box) ? give(out, box, p, texts.get(box.idx)) : out;
  }, layout);
}
