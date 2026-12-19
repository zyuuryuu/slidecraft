/**
 * body-box-fit.ts — #820 never-silent: body text that DID bind, but to a placeholder too small to show it.
 *
 * body-overflow (deck-diagnostics) measures every slide against ONE template-wide box (contentBodyBox =
 * the 1-body content layout's body, e.g. 18 lines). A slide that lands on another layout binds its body
 * to THAT layout's box, which can be far smaller (技術報告 06_まとめ: the first body was a 1-line lead
 * strip), so the text was clipped while every diagnostic stayed silent. This reads the box the body
 * actually binds to — the SAME BindingPlan export/preview draw from (ADR-0030, R8) — and that box's
 * capacity from the catalog (the SAME charsPerLine/maxLines estimate body-overflow uses, paragraphLines).
 *
 * Pure logic (R2).
 */
import type { SlideIR } from "./slide-schema";
import type { CatalogEntry } from "./template-catalog";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import type { BindingPlan } from "./placeholder-binding";
import { isBlankParagraphs } from "./placeholder-binding";
import { paragraphLines } from "./distill";
import { isFieldIdx } from "./field-rows";
import { isGroupedSlide } from "./slide-markers";
import { detectGroups } from "./group-layout";

export interface BodyBoxOverflow {
  placeholder: PlaceholderInfo; // the layout box the body text binds to
  lines: number; // estimated lines the bound text needs at that box's width
  maxLines: number; // lines that box holds (catalog estimate; 0 = a degenerate box)
}

/**
 * Bound text bodies that need more lines than their box holds. Skips: field rows (Takeaway:/Source:, their
 * own rescue/diagnostics), boxes a visual replaces (`occupied` — visual-shadowed-content reports those),
 * blank content, and boxes the catalog cannot measure (no width estimate, or an estimate under one line).
 *
 * Scope: the plain (non-group) binding only. A grouped slide on a group layout (card/step/kpi/compare)
 * binds DERIVED per-cell content into small label/number/value boxes whose line estimate is too coarse
 * (measured on the samples × shipped templates: dozens of hits on boxes that render fine), and its value
 * box already has kpi-value-overflow's width-measured check. Sub-1-line boxes are skipped for the same
 * reason (e.g. card number badges estimate at 0 lines yet hold their digit).
 */
export function bodyBoxOverflows(
  slide: SlideIR,
  layout: LayoutInfo,
  entry: CatalogEntry | undefined,
  plan: BindingPlan,
  occupied: ReadonlyMap<string, unknown>,
): BodyBoxOverflow[] {
  if (!entry || (isGroupedSlide(slide) && detectGroups(layout))) return []; // same gate as slideBindingPlan
  const out: BodyBoxOverflow[] = [];
  for (const a of plan.assignments) {
    if (a.placeholder.role !== "body" || isFieldIdx(a.content.idx) || occupied.has(a.placeholder.idx)) continue;
    const paragraphs = a.content.content.paragraphs;
    if (isBlankParagraphs(paragraphs)) continue;
    const box = entry.placeholders.find((p) => p.idx === a.placeholder.idx);
    const ph = layout.placeholders.find((p) => p.idx === a.placeholder.idx);
    if (!box || !ph || box.charsPerLine <= 0 || box.maxLines < 1) continue;
    const lines = paragraphs.reduce((n, p) => n + paragraphLines(p, box.charsPerLine), 0);
    if (lines > box.maxLines) out.push({ placeholder: ph, lines, maxLines: box.maxLines });
  }
  return out;
}
