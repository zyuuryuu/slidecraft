/**
 * body-box-fit.ts — #820 never-silent: body text that DID bind, but to a placeholder too small to show it.
 *
 * body-overflow (deck-diagnostics) measures every slide against ONE template-wide box (contentBodyBox =
 * the 1-body content layout's body, e.g. 18 lines). A slide that lands on another layout binds its body
 * to THAT layout's box, which can be far smaller (技術報告 06_まとめ: the first body was a 1-line lead
 * strip), so the text was clipped while every diagnostic stayed silent. This reads the box the body
 * actually binds to — the SAME BindingPlan export/preview draw from (ADR-0030, R8) — and measures the text
 * in it as drawn (#954, text-fit.bodyTextFit — the estimate body-overflow and the split on request read too).
 *
 * Pure logic (R2).
 */
import type { SlideIR } from "./slide-schema";
import type { CatalogEntry } from "./template-catalog";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import type { BindingPlan } from "./placeholder-binding";
import { isBlankParagraphs } from "./placeholder-binding";
import { bodyTextFit } from "./text-fit";
import { isFieldIdx } from "./field-rows";
import { isGroupedSlide } from "./slide-markers";
import { headFits } from "./panel-heads";
import { detectGroups, kpiValueSlot, type GroupLayoutShape } from "./group-layout";

export interface BodyBoxOverflow {
  placeholder: PlaceholderInfo; // the layout box the body text binds to
  lines: number; // estimated lines the bound text needs at that box's width
  maxLines: number; // lines that box holds
  what: "本文" | "見出し"; // what the box shows (a group's heading box: step name, option name, KPI label)
}

/**
 * Bound text bodies that need more lines than their box holds. Skips: field rows (Takeaway:/Source:, their
 * own rescue/diagnostics), boxes a visual replaces (`occupied` — visual-shadowed-content reports those),
 * blank content, and boxes the catalog cannot measure (no width estimate, or an estimate under one line).
 *
 * A grouped slide on a group layout (card/step/kpi/compare) is measured per cell — see groupCellOverflows (#985).
 */
export function bodyBoxOverflows(
  slide: SlideIR,
  layout: LayoutInfo,
  entry: CatalogEntry | undefined,
  plan: BindingPlan,
  occupied: ReadonlyMap<string, unknown>,
): BodyBoxOverflow[] {
  if (!entry) return [];
  const shape = isGroupedSlide(slide) ? detectGroups(layout) : null; // same gate as slideBindingPlan
  if (shape) return groupCellOverflows(shape, layout, plan, occupied);
  const out: BodyBoxOverflow[] = [];
  for (const a of plan.assignments) {
    if (a.placeholder.role !== "body" || isFieldIdx(a.content.idx) || occupied.has(a.placeholder.idx)) continue;
    const paragraphs = a.content.content.paragraphs;
    if (isBlankParagraphs(paragraphs)) continue;
    const box = entry.placeholders.find((p) => p.idx === a.placeholder.idx);
    const ph = layout.placeholders.find((p) => p.idx === a.placeholder.idx);
    if (!ph || !(box ? box.charsPerLine > 0 && box.maxLines >= 1 : ph.ownStyle)) continue; // ownStyle: a box made for this slide
    const fit = bodyTextFit(paragraphs, ph.style);
    if (fit.lines > fit.maxLines) out.push({ placeholder: ph, lines: Math.ceil(fit.lines), maxLines: Math.floor(fit.maxLines), what: "本文" });
  }
  return out;
}

/**
 * #985: the heading and body cells of a group (KPI / step / compare / card), measured by the same bodyTextFit.
 * The cell's job comes from the group's slot, not the placeholder role (group cells may sit on idx 15/16).
 * Skips the number badge (chrome) and the KPI value box (kpi-value-overflow measures its width).
 *
 * Label boxes are often drawn exactly one line tall, so the estimate says they hold 0.6–0.95 of a line although
 * the one line shows fine (every bundled template has such boxes). A cell therefore always holds one line.
 */
function groupCellOverflows(shape: GroupLayoutShape, layout: LayoutInfo, plan: BindingPlan, occupied: ReadonlyMap<string, unknown>): BodyBoxOverflow[] {
  const out: BodyBoxOverflow[] = [];
  for (const group of shape.groups) {
    const valueIdx = kpiValueSlot(shape, group, layout)?.phIdx;
    const hasBody = group.some((s) => s.role === "body");
    for (const slot of group) {
      if ((slot.role !== "heading" && slot.role !== "body") || slot.phIdx === valueIdx || occupied.has(slot.phIdx)) continue;
      const ph = layout.placeholders.find((p) => p.idx === slot.phIdx);
      const paragraphs = plan.assignments.find((a) => a.placeholder.idx === slot.phIdx)?.content.content.paragraphs;
      if (!ph || !paragraphs || isBlankParagraphs(paragraphs) || ph.style.fontSize <= 0) continue;
      if (slot.role === "heading" && headFits(ph, paragraphs)) continue; // drawn broken at phrases, in a box fitted to it
      const fit = bodyTextFit(paragraphs, ph.style);
      const maxLines = Math.max(fit.maxLines, 1);
      // A heading cell with no body cell beside it holds the whole item (group-binding's single-slot group).
      if (fit.lines > maxLines) out.push({ placeholder: ph, lines: Math.ceil(fit.lines), maxLines: Math.floor(maxLines), what: slot.role === "heading" && hasBody ? "見出し" : "本文" });
    }
  }
  return out;
}
