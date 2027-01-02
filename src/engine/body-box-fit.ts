/**
 * body-box-fit.ts — text that is drawn, but in a box too small for it (#820 / #985). One measurement for every text
 * box of the slide except the title (title-fit) and a KPI value (kpi-overflow): body columns, the cells of a group, the
 * cover's subtitle, date and contact lines.
 *
 * It measures what export and preview draw: the BindingPlan's assignments with the rows field-rescue moved into a box
 * (ADR-0030, R8), in the box's own size and margins, with bodyTextFit — the estimate the auto split reads too (#954).
 * Text a figure replaces is left to visual-shadowed-content.
 *
 * Pure logic (R2).
 */
import type { Paragraph, PlaceholderContent, SlideIR } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import type { BindingPlan } from "./placeholder-binding";
import { isBlankParagraphs } from "./placeholder-binding";
import { bodyTextFit, paragraphSizePt, paragraphWidthIn, type FitStyle } from "./text-fit";
import { baseLineFactor } from "./list-indent";
import { isFieldIdx } from "./field-rows";
import { isGroupedSlide } from "./slide-markers";
import { headFits } from "./panel-heads";
import { detectGroups, kpiValueSlot } from "./group-layout";
import { planFieldRescue, applyFieldRescue } from "./field-rescue";
import { placeholderRole } from "./template-catalog";
import { LINE_HEIGHT, measureLines, slideRoleContent } from "./title-fit";
import { drawnText } from "./drawn-text";
import { DEFAULT_INSETS } from "./text-insets";
import { SLIDE_IN } from "./visual-placement";

export interface TextBoxOverflow {
  placeholder: PlaceholderInfo; // the layout box the text is drawn in
  lines: number; // estimated lines the text needs at that box's width
  maxLines: number; // lines that box holds
  what: "本文" | "見出し" | "副題" | "文字"; // what the box shows ("見出し" = a group's heading: step name, KPI label)
  /** The slide's one running text: it can be split over slides, or made a table. */
  main: boolean;
  /** Up to one line over and clear of every other text and figure (it hangs a little below its box), or over only if the
   *  letters are as wide as estimated. */
  slight: boolean;
  /** Where the estimated text ends (inches from the slide's top): past 0 or the slide's height it is cut off in a PDF or a picture. */
  textTop: number;
  textBottom: number;
}

/** Less than this over (in lines) is inside the estimate's own error: 92 boxes drawn that way, 7 showed it, none touched
 *  anything (2026-12-28, 26,000 boxes drawn by Chrome at PowerPoint's line height). */
const TOLERANCE = 0.35;
/** From two lines on, 258 of 272 boxes ran into something; up to one line over, 9 of 105 did, and those are told apart
 *  by where the text ends. */
const SLIGHT = 1;
/** The estimated width of Latin letters and digits is off by about this much either way. */
const WIDTH_ERROR = 1.05;
/** Line boxes this close (in) still show clear glyphs: a line is 1.2em tall, its letters about 1em. */
const TOUCH_IN = 0.05;

/** Lines the breaks of drawn-text add to the estimate: it may break a line earlier than the box's width would. */
function brokenLines(written: readonly Paragraph[], drawn: readonly Paragraph[], style: FitStyle): number {
  return written.reduce((n, p, i) => {
    if (drawn[i] === p) return n;
    const lines = drawn[i].segments.map((s) => s.text).join("").split("\n").length;
    return n + Math.max(0, lines - measureLines([p], { w: paragraphWidthIn(p, style), h: 0 }, paragraphSizePt(p, style)).lines);
  }, 0);
}

/** The box at the full width its text has. The estimates keep 0.1in free on each side even where the template keeps less,
 *  a margin that is right for choosing sizes; a warning made from it names text that PowerPoint shows inside its box. */
function atFullWidth(style: PlaceholderInfo["style"]): PlaceholderInfo["style"] {
  const { l, r } = style.insets ?? DEFAULT_INSETS;
  return { ...style, w: style.w + Math.max(0, DEFAULT_INSETS.l + DEFAULT_INSETS.r - l - r) };
}

/** Text taller than its box runs out at the side its anchor leaves open: down, up (bottom), or both (middle). */
function textSpan({ style, anchor }: PlaceholderInfo, height: number): { textTop: number; textBottom: number } {
  const { t, b } = style.insets ?? DEFAULT_INSETS;
  const room = style.h - t - b;
  const textTop = style.y + t + (anchor === "b" ? room - height : anchor === "ctr" ? (room - height) / 2 : 0);
  return { textTop, textBottom: textTop + height };
}

/**
 * The text boxes whose text needs more lines than they hold. A box always holds one line: label and heading boxes are
 * often drawn a little lower than their one line, which shows fine (every bundled template has such boxes).
 */
export function textBoxOverflows(slide: SlideIR, layout: LayoutInfo, plan: BindingPlan, occupied: ReadonlyMap<string, unknown>): TextBoxOverflow[] {
  const shape = isGroupedSlide(slide) ? detectGroups(layout) : null; // same gate as slideBindingPlan
  const slots = new Map((shape?.groups ?? []).flatMap((group) => {
    const value = shape && kpiValueSlot(shape, group, layout)?.phIdx;
    const hasBody = group.some((s) => s.role === "body");
    // A heading cell with no body cell beside it holds the whole item (group-binding's single-slot group).
    return group.map((s) => [s.phIdx, s.phIdx === value || (s.role !== "heading" && s.role !== "body") ? undefined : s.role === "heading" && hasBody ? "見出し" as const : "本文" as const] as const);
  }));
  const title = slideRoleContent(slide, "title");
  const bound = new Map(plan.assignments.map((a) => [a.placeholder.idx, a.content.content] as const));
  const drawn = applyFieldRescue(bound, planFieldRescue(slide, layout, bound));
  const bodies = layout.placeholders.filter((p) => drawn.has(p.idx) && !slots.has(p.idx) && placeholderRole(p) === "body" && !isFieldIdx(drawn.get(p.idx)!.idx));
  const measure = (ph: PlaceholderInfo, content: PlaceholderContent, wider = 1) => {
    const full = atFullWidth(ph.style);
    const style = { ...full, w: full.w * wider };
    const fit = bodyTextFit(content.paragraphs, style);
    const lines = fit.lines + brokenLines(content.paragraphs, drawnText(slide, content, ph).paragraphs, style);
    return { lines, maxLines: Math.max(fit.maxLines, 1), ...textSpan(ph, (ph.style.fontSize * LINE_HEIGHT * baseLineFactor(ph.style.levelSpacing) * lines) / 72) };
  };
  /** Does text that ends outside `ph` run into something drawn there, or off the slide? */
  const collides = (ph: PlaceholderInfo, { textTop, textBottom }: { textTop: number; textBottom: number }): boolean =>
    textTop < 0 || textBottom > SLIDE_IN.h || layout.placeholders.some((o) => {
      const content = drawn.get(o.idx);
      if (o === ph || (!occupied.has(o.idx) && (!content || isBlankParagraphs(content.paragraphs)))) return false;
      if (o.style.x >= ph.style.x + ph.style.w || ph.style.x >= o.style.x + o.style.w) return false;
      const there = !occupied.has(o.idx) && content && content !== title ? measure(o, content) : { textTop: o.style.y, textBottom: o.style.y + o.style.h };
      return Math.min(textBottom, there.textBottom) - Math.max(textTop, there.textTop) > TOUCH_IN;
    });
  const out: TextBoxOverflow[] = [];
  for (const ph of layout.placeholders) {
    const content = drawn.get(ph.idx);
    if (!content || content === title || occupied.has(ph.idx) || isBlankParagraphs(content.paragraphs) || ph.style.fontSize <= 0) continue;
    if (slots.has(ph.idx) && !slots.get(ph.idx)) continue;
    if (slots.get(ph.idx) === "見出し" && headFits(ph, content.paragraphs)) continue; // drawn broken at phrases, in a box fitted to it
    const { lines, maxLines, textTop, textBottom } = measure(ph, content);
    const over = lines - maxLines;
    const sure = measure(ph, content, WIDTH_ERROR).lines - maxLines;
    if (!(over > TOLERANCE)) continue;
    const role = placeholderRole(ph);
    const isBody = bodies.includes(ph) || !!ph.belowOf;
    const caption = !isBody && !slots.has(ph.idx); // a source, date or subtitle line: its box is one line tall by design, notes run on below it
    out.push({
      placeholder: ph, lines: Math.ceil(lines - 1e-6), maxLines: Math.floor(maxLines + 1e-6),
      what: slots.get(ph.idx) ?? (isBody ? "本文" : role === "subtitle" ? "副題" : "文字"),
      main: isBody && bodies.length === 1, slight: sure <= TOLERANCE || ((over <= SLIGHT || caption) && !collides(ph, { textTop, textBottom })),
      textTop, textBottom,
    });
  }
  return out;
}

/** Line height of a code block, as the preview and the export set it. */
export const CODE_LINE_EM = 1.35;

/** Width (em) of a half-width letter in the narrowest common code font (Consolas). A full-width one is 1em. */
const CODE_CHAR_EM = 0.55;

/** The lines a code block takes in its box, long lines wrapped: never more than are drawn. */
export function codeLines(content: string, { w, fontSize, insets = DEFAULT_INSETS }: PlaceholderInfo["style"]): number {
  const room = ((w - insets.l - insets.r) * 72) / fontSize;
  return content.replace(/\n+$/, "").split("\n").reduce((n, line) => {
    const em = [...line].reduce((sum, c) => sum + (c.codePointAt(0)! < 0x2000 ? CODE_CHAR_EM : 1), 0);
    return n + Math.max(1, Math.ceil(em / room - 1e-6));
  }, 0);
}

/** A code block that runs out of its box by more than a line: its lines and the lines the box holds. */
export function codeOverflow(content: string, style: PlaceholderInfo["style"]): { lines: number; maxLines: number } | undefined {
  const { h, fontSize, insets = DEFAULT_INSETS } = style;
  const lines = codeLines(content, style);
  const maxLines = ((h - insets.t - insets.b) * 72) / (fontSize * CODE_LINE_EM);
  return lines - maxLines > SLIGHT ? { lines, maxLines: Math.floor(maxLines + 1e-6) } : undefined;
}
