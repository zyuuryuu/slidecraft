/**
 * body-arrange-layout.ts — #855 (ADR-0044 D2): `<!-- arrange: stack|fill -->` puts body text and ONE visual
 * (table / diagram / mermaid / image) in the SAME body region of a 1-body layout — stacked (text on top,
 * the visual below) or "fill" (text is the main content, the visual takes the largest free space).
 *
 * How: the resolved layout is rewritten for that slide only. Its single body placeholder is narrowed to the
 * text's box (style + `<a:xfrm>`, so preview, PPTX and the body text all read one rectangle), and a
 * figure-only body region is appended for the visual's box. The slide's visual is already placed at ordinal
 * 2 (figure-placement.slideArrange), so everything downstream — binding (ADR-0030), figureRegions, the
 * export, the preview and deck-diagnostics — keeps working unchanged on the arranged layout, and the split
 * is computed once, here (R8). No template layout is added (independent of the #822 refresh).
 *
 * A slide without the marker, or one the marker does not apply to, gets the SAME layout object back →
 * byte-identical output. The split itself is body-arrange.arrangeBody; text height uses title-fit's
 * measureLines (the one wrap estimate, R8). Pure (R2).
 */
import type { SlideIR } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo, TemplateData } from "./template-loader";
import { slideArrange, type ArrangeMarker } from "./figure-placement";
import { slideFigures } from "./slide-figures";
import type { Arranged } from "./body-arrange";
import { figureAspect, fitTextAndFigure } from "./body-figure-fit";
import { bodyPlaceholders } from "./visual-placement";
import { placeholderRole } from "./template-catalog";
import { withCallout } from "./field-rows";
import { balancedLayout } from "./body-balance";
import { autoStackedLayout } from "./body-auto-stack";
import { figureSplitLayout } from "./body-figure-split";
import { figuresLayout } from "./body-figures";
import { denseColumns, placedLayout } from "./body-place";
import { sectionsLayout } from "./body-sections";
import { splitBody } from "./body-split";
import { fitPanels, snugSteps, snugSubtitle } from "./panel-fit";
import { fitHeads } from "./panel-heads";
import { enlargePanelText, settlePanels } from "./panel-settle";
import { withColumnFigures } from "./column-figures";
import { soloImageLayout } from "./solo-image";
import { drawnSlide } from "./group-draw";
import { withTakeawayBand } from "./takeaway-band";
import { withSubtitleBand } from "./subtitle-band";
import { withSourceRoom } from "./source-room";
import { withTextBelow } from "./text-below";
import { columnWidths, widthSkip, withWrittenBoxes, writtenWidths, type WidthSkip } from "./column-widths";

/** What a text below the table takes besides its own height: its gap and its margins. */
const ROOM_BELOW_IN = 0.25;

export interface SlideArrangement extends Arranged {
  /** The layout's body placeholder that was split. */
  body: PlaceholderInfo;
}

/** Why a marked slide is NOT arranged. `bodies` = how many body boxes the layout has. */
export type ArrangeSkip =
  | { code: "noFigure" | "manyFigures" | "codeFigure" | "noText" | "columns" | "pictureFrame" }
  | { code: "layoutBodies"; bodies: number };

/** The one judgment of "the marker has no effect here": deck-diagnostics words it (arrangeSkipReason), the
 *  slide form disables the choice with its own wording in ja / en (#992). */
export function arrangeSkip(slide: SlideIR, layout: Pick<LayoutInfo, "placeholders"> | undefined): ArrangeSkip | undefined {
  if (!slide.arrange) return undefined;
  if (!slideArrange(slide)) {
    const figs = slideFigures(slide);
    if (figs.length === 0) return { code: "noFigure" };
    if (figs.length > 1) return { code: "manyFigures" };
    if (figs[0].kind === "code") return { code: "codeFigure" };
    return { code: slide.placeholders.some((p) => /^[1-9]$/.test(p.idx)) ? "columns" : "noText" };
  }
  if (!layout) return undefined;
  const bodies = bodyPlaceholders(layout.placeholders);
  if (bodies.length !== 1) return { code: "layoutBodies", bodies: bodies.length };
  if (slideFigures(slide)[0].kind === "image" && layout.placeholders.some((p) => placeholderRole(p) === "picture")) {
    return { code: "pictureFrame" };
  }
  return undefined;
}

/** arrangeSkip in words, for deck-diagnostics (the slide is drawn side by side). */
export function arrangeSkipReason(slide: SlideIR, layout: Pick<LayoutInfo, "placeholders"> | undefined): string | undefined {
  const skip = arrangeSkip(slide, layout);
  switch (skip?.code) {
    case undefined: return undefined;
    case "noFigure": return "図・表がありません";
    case "manyFigures": return "図・表が 2 つ以上あります（並べ方は本文＋図・表 1 つのスライドだけ）";
    case "codeFigure": return "コードは本文枠に入るため並べ方を指定できません";
    case "noText": return "本文がありません（並べ方は本文＋図・表 1 つのスライドだけ）";
    case "columns": return "本文が 2 つ以上の枠（列）に分かれています";
    case "layoutBodies": return `このレイアウトは本文の枠が ${(skip as { bodies: number }).bodies} つあるため横に並べました`;
    case "pictureFrame": return "このレイアウトには画像の枠があるため、画像はその枠に置きました";
  }
}

/** The split of the slide's body region on `layout`, or undefined when the marker does not apply there. */
export function slideArrangement(slide: SlideIR, layout: Pick<LayoutInfo, "placeholders"> | undefined): SlideArrangement | undefined {
  const mode: ArrangeMarker | undefined = slideArrange(slide);
  if (!mode || !layout || arrangeSkip(slide, layout)) return undefined;
  const [body, second] = bodyPlaceholders(layout.placeholders);
  if (!body || second) return undefined; // a table in the text (#1325) on a pinned layout of two boxes: side by side
  const st = body.style;
  if (!(st.w > 0 && st.h > 0)) return undefined;
  const text = withCallout(slide, layout, slide.placeholders.find((p) => p.idx === "1")!.paragraphs); // #1282
  const figure = slideFigures(slide)[0];
  const arranged = fitTextAndFigure(body, text, figure, mode);
  const tight = arranged.issues.length > 0 || arranged.drawn.h + ROOM_BELOW_IN > arranged.figure.h;
  return { ...(!slide.arrange && tight ? fitTextAndFigure(body, text, figure, "side") : arranged), body };
}

type Arrangeable = Pick<LayoutInfo, "placeholders" | "takeawayBand" | "subtitleBand"> & Partial<Pick<LayoutInfo, "decorations">>;

/** The layout as this slide draws it: for an arranged slide, its body narrowed to the text box plus a
 *  figure-only body region for the visual; a visual-only slide whose Takeaway has no slot makes room for it
 *  (takeaway-band); a subtitle without a box gets its place (subtitle-band); otherwise the SAME object (byte-identical). */
export function arrangedLayout<L extends Arrangeable>(slide: SlideIR, layout: L): L;
export function arrangedLayout<L extends Arrangeable>(slide: SlideIR, layout: L | undefined): L | undefined;
export function arrangedLayout<L extends Arrangeable>(slide: SlideIR, raw: L | undefined): L | undefined {
  if (!raw) return raw;
  const placed = withTextBelow(slide, placedFor(slide, raw)); // #1325: last, so it reads the boxes as they are drawn
  return placed === raw ? raw : { ...placed, arranged: true };
}

function placedFor<L extends Arrangeable>(slide: SlideIR, raw: L): L {
  const layout = withWrittenBoxes(slide, snugSubtitle(slide, soloImageLayout(slide, withSubtitleBand(slide, withSourceRoom(slide, raw))))); // #1110: first, so everything below lays out in the room that is left
  const sections = sectionsLayout(slide, layout); // more texts than boxes: the body area is divided for them
  if (sections !== layout) return columnWidths(slide, sections);
  const columns = withColumnFigures(slide, layout); // #1140: a figure written in a column goes to that column's box
  if (columns !== layout) return denseColumns(slide, fitPanels(slide, withTakeawayBand(slide, withColumnFigures(slide, columnWidths(slide, layout)))));
  const own = writtenWidths(slide, layout); // the author set the columns' widths: nothing below may move them again
  if (own) return denseColumns(slide, balancedLayout(slide, withTakeawayBand(slide, own)));
  const a = slideArrangement(slide, layout);
  // #973: a visual-only slide's Takeaway / #977: 文字だけのスライドの本文を中央寄りに（図の有無で分かれ、両方は掛からない）
  if (!a) {
    const split = figureSplitLayout(slide, layout, figureAspect); // short text beside a figure: the figure's column is the wider one
    const stacked = autoStackedLayout(slide, split); // #1074: a wide figure that is unreadable beside the text goes below it
    // #1111: more figures than boxes → the body area is divided for them (body-figures).
    const base = stacked !== split ? stacked : snugSteps(slide, settlePanels(slide, balancedLayout(slide, enlargePanelText(slide, fitPanels(slide, fitHeads(slide, withTakeawayBand(slide, figuresLayout(slide, columnWidths(slide, split)))))))));
    return placedLayout(slide, layout, base); // text and figures that do not read well there are placed anew (body-place)
  }
  const split = splitBody(layout, a.body, a.text, a.figure);
  return slide.arrange || a.mode !== "side" ? split : placedLayout(slide, layout, split); // #1325: no room to stack them
}

/** findLayout for one slide: the named layout of the template, arranged for the slide (#855). The ONE
 *  lookup the export, the preview, the thumbnails, the HTML export and the MCP raster share. */
export function findSlideLayout(tpl: Pick<TemplateData, "layouts">, slide: SlideIR, name: string): LayoutInfo | undefined {
  const layout = tpl.layouts.find((l) => l.name === name);
  return arrangedLayout(drawnSlide(slide, layout), layout);
}

export interface ArrangeIssue {
  /** not-applied: the marker had no effect (drawn side by side) · cramped: arranged, but too tight. */
  kind: "not-applied" | "cramped";
  message: string;
}

/** never-silent (#855): why an `arrange` marker did nothing on `layout` (the resolved, un-arranged one), or
 *  the planner's problems (too little room for the visual, text taller than the box). [] = fine. */
export function arrangeIssues(slide: SlideIR, layout: Pick<LayoutInfo, "placeholders">): ArrangeIssue[] {
  if (!slide.arrange) return [];
  const skip = arrangeSkipReason(slide, layout);
  if (skip) return [{ kind: "not-applied", message: skip }];
  return (slideArrangement(slide, withSubtitleBand(slide, layout))?.issues ?? []).map((message) => ({ kind: "cramped" as const, message }));
}

/** Why the widths written in `<!-- col width=40% -->` do nothing on `layout` (the resolved, un-arranged one). */
export function columnWidthSkip(slide: SlideIR, layout: Pick<LayoutInfo, "placeholders">): WidthSkip | undefined {
  return slide.columnWidths && widthSkip(slide, sectionsLayout(slide, withWrittenBoxes(slide, withSubtitleBand(slide, layout))));
}

const WIDTH_SKIP_TEXT: Record<WidthSkip, string> = {
  group: "このレイアウトは見出しと本文の組で描くため、列の幅は変えられません",
  oneColumn: "列が 2 つ以上ありません",
  boxes: "このレイアウトには、列の数だけ横に並んだ本文の枠がありません",
  decorated: "このレイアウトは列ごとにカードや線が敷いてあり、枠だけを動かすと外れます。別のレイアウトにするか、幅の指定を外してください",
};
/** What `arrange` and the written column widths could not do on `layout`, as deck-diagnostics reports it. */
export function placementIssues(slide: SlideIR, layout: Pick<LayoutInfo, "placeholders">): { id: "arrange-cramped" | "arrange-not-applied" | "column-width-not-applied"; message: string }[] {
  const skip = columnWidthSkip(slide, layout);
  return [
    ...arrangeIssues(slide, layout).map((a) => ({
      id: a.kind === "cramped" ? "arrange-cramped" as const : "arrange-not-applied" as const,
      message: `並べ方（arrange: ${slide.arrange}）: ${a.message}`,
    })),
    ...(skip ? [{ id: "column-width-not-applied" as const, message: `列の幅（<!-- col width=… -->）: ${WIDTH_SKIP_TEXT[skip]}` }] : []),
  ];
}
