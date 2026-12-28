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
import type { Paragraph, SlideIR } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import type { BindingPlan } from "./placeholder-binding";
import { isBlankParagraphs } from "./placeholder-binding";
import { bodyTextFit, paragraphSizePt, paragraphWidthIn, type FitStyle } from "./text-fit";
import { isFieldIdx } from "./field-rows";
import { isGroupedSlide } from "./slide-markers";
import { detectGroups, kpiValueSlot } from "./group-layout";
import { planFieldRescue, applyFieldRescue } from "./field-rescue";
import { placeholderRole } from "./template-catalog";
import { measureLines, slideRoleContent } from "./title-fit";
import { drawnText } from "./drawn-text";
import { textBoxStyle } from "./text-box-style";

export interface TextBoxOverflow {
  placeholder: PlaceholderInfo; // the layout box the text is drawn in
  lines: number; // estimated lines the text needs at that box's width
  maxLines: number; // lines that box holds
  what: "本文" | "見出し" | "副題" | "文字"; // what the box shows ("見出し" = a group's heading: step name, KPI label)
  /** The slide's one running text: it can be split over slides, or made a table. */
  main: boolean;
  /** Under one line over: it hangs a little below its box, and on most templates nothing is there. */
  slight: boolean;
}

/** Less than this over (in lines) is inside the estimate's own error: 92 boxes drawn that way, 7 showed it, none touched
 *  anything (2026-12-28, 26,000 boxes drawn by Chrome at PowerPoint's line height). */
const TOLERANCE = 0.35;
/** Up to one line over, 9 of 105 boxes ran into something; from two lines on, 258 of 272 did. */
const SLIGHT = 1;

/** Lines the breaks of drawn-text add to the estimate: it may break a line earlier than the box's width would. */
function brokenLines(paragraphs: readonly Paragraph[], style: FitStyle): number {
  return paragraphs.reduce((n, p) => {
    const text = p.segments.map((s) => s.text).join("");
    if (!text.includes("\n")) return n;
    const whole = measureLines([{ ...p, segments: [{ text: text.replace(/\n/g, "") }] }], { w: paragraphWidthIn(p, style), h: 0 }, paragraphSizePt(p, style)).lines;
    return n + Math.max(0, text.split("\n").length - whole);
  }, 0);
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
  const out: TextBoxOverflow[] = [];
  for (const ph of layout.placeholders) {
    const content = drawn.get(ph.idx);
    if (!content || content === title || occupied.has(ph.idx) || isBlankParagraphs(content.paragraphs) || ph.style.fontSize <= 0) continue;
    if (slots.has(ph.idx) && !slots.get(ph.idx)) continue;
    const style = textBoxStyle(ph.style);
    const fit = bodyTextFit(content.paragraphs, style);
    const lines = fit.lines + brokenLines(drawnText(slide, content, ph).paragraphs, style);
    const maxLines = Math.max(fit.maxLines, 1);
    const over = lines - maxLines;
    if (!(over > TOLERANCE)) continue;
    const role = placeholderRole(ph);
    const isBody = bodies.includes(ph);
    out.push({
      placeholder: ph, lines: Math.ceil(lines - 1e-6), maxLines: Math.floor(maxLines + 1e-6),
      what: slots.get(ph.idx) ?? (isBody ? "本文" : role === "subtitle" ? "副題" : "文字"),
      main: isBody && bodies.length === 1, slight: over <= SLIGHT,
    });
  }
  return out;
}
