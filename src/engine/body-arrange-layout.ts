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
import type { SlideIR, FigureBlock } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo, TemplateData } from "./template-loader";
import { slideArrange, type ArrangeMarker } from "./figure-placement";
import { slideFigures } from "./slide-figures";
import { arrangeBody, type Arranged } from "./body-arrange";
import { bodyPlaceholders, resolvedImageAspect } from "./visual-placement";
import { placeholderRole } from "./template-catalog";
import { measureLines } from "./title-fit";
import { baseLineFactor, DEFAULT_MARL_PT, gapAbovePt } from "./list-indent";
import { estimateTableRowHeightsIn } from "./table-layout";
import { parseDiagramYaml } from "./diagram-node-shrink";
import { computeLayout } from "./layout-engine";
import { balancedLayout } from "./body-balance";
import { autoStackedLayout } from "./body-auto-stack";
import { drawnSlide } from "./group-draw";
import { withShapeXfrm } from "./ooxml-geom";
import { withTakeawayBand } from "./takeaway-band";
import { withSubtitleBand } from "./subtitle-band";

const EMU_PER_IN = 914400;
const INSET_IN = 0.1; // measureLines' box inset (top + bottom)
const LINE_HEIGHT = 1.2; // measureLines' line height
const DEFAULT_PT = 18;
const BULLET_INDENT_IN = DEFAULT_MARL_PT / 72; // the hanging indent of a template that states none (#954)
const BORDER_IN = 1 / 96; // one 1px cell border at the preview's 96 px/in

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

/** The figure's intrinsic w/h where it can be known without drawing it; undefined = it fits any box.
 *  (A table has a natural height instead — see slideArrangement.) */
function figureAspect(f: FigureBlock): number | undefined {
  if (f.kind === "image") return resolvedImageAspect(f);
  if (f.kind === "mermaid") {
    const vb = /viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/.exec(f.svgCache ?? "");
    return vb && Number(vb[2]) > 0 ? Number(vb[1]) / Number(vb[2]) : undefined;
  }
  if (f.kind === "diagram") {
    const spec = parseDiagramYaml(f.yaml);
    const pos = spec ? computeLayout(spec) : [];
    if (pos.length === 0) return undefined;
    const w = Math.max(...pos.map((p) => p.x + p.w)) - Math.min(...pos.map((p) => p.x));
    const h = Math.max(...pos.map((p) => p.y + p.h)) - Math.min(...pos.map((p) => p.y));
    return w > 0 && h > 0 ? w / h : undefined;
  }
  return undefined;
}

/** The split of the slide's body region on `layout`, or undefined when the marker does not apply there. */
export function slideArrangement(slide: SlideIR, layout: Pick<LayoutInfo, "placeholders"> | undefined): SlideArrangement | undefined {
  const mode: ArrangeMarker | undefined = slideArrange(slide);
  if (!mode || !layout || arrangeSkip(slide, layout)) return undefined;
  const body = bodyPlaceholders(layout.placeholders)[0];
  const st = body.style;
  if (!(st.w > 0 && st.h > 0)) return undefined;
  const paragraphs = slide.placeholders.find((p) => p.idx === "1")!.paragraphs;
  const pt = st.fontSize > 0 ? st.fontSize : DEFAULT_PT;
  // measureLines' wrap estimate (R8) + what PowerPoint adds around it: the bullet's hanging indent narrows
  // the line, and each paragraph has space before it (bundled masters: 6pt or 20% of a line). Errs tall —
  // a gap under the text is harmless, text running into the figure is not.
  const indent = paragraphs.some((p) => p.bullet) ? BULLET_INDENT_IN : 0;
  // A template that states wider spacing (#977) is taken at its word.
  const lineEm = LINE_HEIGHT * baseLineFactor(st.levelSpacing);
  const ownGap = Math.max(0, ...paragraphs.map((_, i) => gapAbovePt(paragraphs, i, st.levelSpacing, pt)));
  const paraGap = (paragraphs.length * Math.max(6, pt * 0.2, ownGap)) / 72;
  const textHeight = (w: number) => measureLines(paragraphs, { w: w - indent, h: 0 }, pt).lines * (pt / 72) * lineEm + paraGap + 2 * INSET_IN;
  const box = { x: st.x, y: st.y, w: st.w, h: st.h };
  const fig = slideFigures(slide)[0];
  // A table takes its estimated rows' height (table-layout, the estimate table-overflow reads) plus one cell
  // border per row line (the preview draws 1px borders that the row estimate leaves out, so a box cut to
  // the bare estimate clips the last row's bottom edge).
  const naturalHeight = fig.kind === "table"
    ? (w: number) => estimateTableRowHeightsIn(fig.rows, w).reduce((a, b) => a + b, 0) + (fig.rows.length + 1) * BORDER_IN
    : undefined;
  return { ...arrangeBody({ box, textHeight, aspect: figureAspect(fig), naturalHeight }, mode), body };
}

const emu = (b: { x: number; y: number; w: number; h: number }) => ({
  x: Math.round(b.x * EMU_PER_IN), y: Math.round(b.y * EMU_PER_IN), cx: Math.round(b.w * EMU_PER_IN), cy: Math.round(b.h * EMU_PER_IN),
});

/** The layout as this slide draws it: for an arranged slide, its body narrowed to the text box plus a
 *  figure-only body region for the visual; a visual-only slide whose Takeaway has no slot makes room for it
 *  (takeaway-band); a subtitle without a box gets its place (subtitle-band); otherwise the SAME object (byte-identical). */
export function arrangedLayout<L extends Pick<LayoutInfo, "placeholders" | "takeawayBand" | "subtitleBand">>(slide: SlideIR, layout: L): L;
export function arrangedLayout<L extends Pick<LayoutInfo, "placeholders" | "takeawayBand" | "subtitleBand">>(slide: SlideIR, layout: L | undefined): L | undefined;
export function arrangedLayout<L extends Pick<LayoutInfo, "placeholders" | "takeawayBand" | "subtitleBand">>(slide: SlideIR, raw: L | undefined): L | undefined {
  if (!raw) return raw;
  const layout = withSubtitleBand(slide, raw); // #1110: first, so everything below lays out in the room that is left
  const a = slideArrangement(slide, layout);
  // #973: a visual-only slide's Takeaway / #977: 文字だけのスライドの本文を中央寄りに（図の有無で分かれ、両方は掛からない）
  if (!a) {
    const stacked = autoStackedLayout(slide, layout); // #1074: a wide figure that is unreadable beside the text goes below it
    return stacked !== layout ? stacked : balancedLayout(slide, withTakeawayBand(slide, layout));
  }
  const text: PlaceholderInfo = { ...a.body, style: { ...a.body.style, ...a.text }, shapeXml: withShapeXfrm(a.body.shapeXml, emu(a.text)) };
  // A longer idx sorts after the body (sortByIdx: length first), so the visual's ordinal 2 lands here.
  const taken = new Set(layout.placeholders.map((p) => p.idx));
  let idx = `${a.body.idx}855`;
  while (taken.has(idx)) idx += "5";
  // resolvedRole pins it as a body whatever its idx / geometry (placeholderRole's ladder would read a short
  // typeless box at an unconventional idx as a strip). It is never drawn as a shape: the visual replaces it.
  const figure: PlaceholderInfo = { ...a.body, idx, name: `${a.body.name} (図)`, style: { ...a.body.style, ...a.figure }, shapeXml: "", resolvedRole: "body" };
  return { ...layout, placeholders: [...layout.placeholders.map((p) => (p === a.body ? text : p)), figure] };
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
