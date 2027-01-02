/**
 * figure-placement.ts — #392 段 2: the ONE resolver of "which body ordinal does each visual of this slide
 * go to" (R8). slideRoleRegions (layout choice), visual-placement (ordinal → placeholder), the PPTX export,
 * the preview / HTML and deck-diagnostics all read it, so the layout is chosen for exactly the regions the
 * renderers then fill.
 *
 * The SlideIR is NOT rewritten: `placeholderIdx` stays what the parser / editor stored (so md and .scft
 * are unchanged); this is a read-time placement.
 *
 * - ONE visual: its own ordinal, as before. A diagram / mermaid at ordinal 1 is SOLO (it fills the slide,
 *   it needs no region) — the historical rule, kept byte for byte.
 * - TWO or more: in source order (slideFigures), each keeps its stored ordinal unless an earlier visual
 *   already took it; then it moves to the next ordinal that neither another visual nor body text uses.
 *   That is what separates 表＋図 (both stored at "1" — or both at "2" beside body text, #390) into two
 *   regions instead of painting one over the other (#434). Nothing is solo: a full-slide figure would
 *   cover the others.
 *
 * - #855 `<!-- arrange: stack|fill -->`: body text + ONE visual sharing ONE body region. The visual goes to
 *   ordinal 2 (never solo), which body-arrange-layout carves out of the single body box of a 1-body layout;
 *   on a layout with 2+ bodies (a pin) it is simply the 2nd column, as without the marker.
 *
 * A behind image is a backmost layer, not a body visual (slideFigures leaves it out). Pure (R2).
 */
import type { SlideIR, FigureBlock } from "./slide-schema";
import { slideFigures } from "./slide-figures";
import { isGroupedSlide } from "./slide-markers";
import { textBelow } from "./text-above";

export interface PlacedFigure {
  figure: FigureBlock;
  /** The body ordinal ("1" = 1st body region) it is placed at. */
  ordinal: string;
  /** Fills the whole slide instead of a region (a lone diagram / mermaid at ordinal 1). */
  solo: boolean;
  /** The first visual of its kind = the singular field editors write (set_slide_diagram, the image drag). */
  primary: boolean;
}

const ordinalOf = (idx: string) => parseInt(idx) || 1;

/** #1140: the columns of a slide split by `<!-- before -->` / `<!-- compare -->` / `<!-- card -->` …, by the ordinals that
 *  have text or a visual, in order: the i-th one goes to the layout's i-th column. The ONE count the layout choice, the text
 *  (group-binding), the visuals (column-figures) and the Before / After labels read (R8). As written: a 2nd visual of one
 *  column does not make a column of its own. */
export function columnOrdinals(slide: SlideIR): number[] {
  const text = slide.placeholders.filter((p) => /^[1-9]$/.test(p.idx)).map((p) => Number(p.idx));
  return [...new Set([...text, ...slideFigures(slide).map((f) => ordinalOf(f.placeholderIdx))])].sort((a, b) => a - b);
}

export type ArrangeMarker = NonNullable<SlideIR["arrange"]>;

/** #1325: a table in the one body with text written below it. It stands in the text, so it is drawn there as with
 *  `arrange: stack`. */
function tableInText(slide: SlideIR, f: FigureBlock): boolean {
  return f.kind === "table" && !slide.groupKind && parseInt(f.placeholderIdx) === 2 && textBelow(slide, f) > 0;
}

/** #855: the slide's `<!-- arrange: … -->` mode when it APPLIES — body text only in the 1st body (idx "1")
 *  and exactly one body visual that is not code (a code block fills a text placeholder, it has no box of
 *  its own). Otherwise undefined: the slide is placed as without the marker (side by side), and
 *  deck-diagnostics says why. The ONE eligibility test placement, classification and the arranged layout
 *  read (R8). */
export function slideArrange(slide: SlideIR): ArrangeMarker | undefined {
  const body = slide.placeholders.filter((p) => /^[1-9]$/.test(p.idx));
  if (body.length !== 1 || body[0].idx !== "1") return undefined;
  const figs = slideFigures(slide);
  if (figs.length !== 1 || figs[0].kind === "code") return undefined;
  return slide.arrange ?? (tableInText(slide, figs[0]) ? "stack" : undefined);
}

export function placedFigures(slide: SlideIR): PlacedFigure[] {
  const figs = slideFigures(slide);
  if (slideArrange(slide)) return [{ figure: figs[0], ordinal: "2", solo: false, primary: true }];
  if (figs.length === 1) {
    const f = figs[0];
    // Text at ordinal 1 too = the same column (#1140): the figure shares its box, it does not fill the slide.
    const alone = !slide.placeholders.some((p) => p.idx === "1");
    return [{ figure: f, ordinal: f.placeholderIdx, solo: alone && (f.kind === "diagram" || f.kind === "mermaid") && ordinalOf(f.placeholderIdx) === 1, primary: true }];
  }
  const text = new Set(slide.placeholders.filter((p) => /^[1-9]$/.test(p.idx)).map((p) => Number(p.idx)));
  const used = new Set<number>();
  const kinds = new Set<string>();
  // In columns the author chose each visual's place: a 2nd visual of one column never takes another column's (#1140).
  const own = isGroupedSlide(slide) ? new Set(figs.map((f) => ordinalOf(f.placeholderIdx))) : new Set<number>();
  return figs.map((f) => {
    let n = ordinalOf(f.placeholderIdx);
    if (used.has(n)) {
      do n++; while (used.has(n) || text.has(n) || own.has(n));
    }
    used.add(n);
    const primary = !kinds.has(f.kind);
    kinds.add(f.kind);
    // An unmoved visual keeps its stored string (nthBody reads both the same way).
    return { figure: f, ordinal: n === ordinalOf(f.placeholderIdx) ? f.placeholderIdx : String(n), solo: false, primary };
  });
}

/** #1109: whether the slide's items can be drawn as shapes. `columns` = the body counts of the template's Alledito column
 *  layouts (Column.3Body.Equal …): three or more cards / options keep one made for that many. Another template's columns are
 *  no such promise (three boxes are often the captions under three photos). An item that holds a figure needs a box of its own. */
export function drawsGroups(slide: SlideIR, columns: readonly number[]): boolean {
  if (!isGroupedSlide(slide) || slideFigures(slide).length > 0) return false;
  const n = slide.placeholders.filter((p) => /^[1-9]$/.test(p.idx)).length;
  return n > 0 && !(n >= 3 && columns.includes(n) && (slide.groupKind === "compare" || slide.groupKind === "card"));
}
