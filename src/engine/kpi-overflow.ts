/**
 * kpi-overflow.ts — #643: a KPI value (the big number) that will not stay on ONE line of its value box.
 *
 * The value box is meant to show the number on a single line; once it wraps ("−18 / %"), it collides with
 * the label or note below. Neither body-overflow (body box capacity) nor title-overflow (title box) looked at
 * that box, so get_deck_issues stayed silent. This module only DIAGNOSES (no shrinking — a separate decision).
 *
 * Every input is read from the path export already uses (R8, no second judgment):
 *   - which box is the value box → group-layout's kpiValueSlot (the same judgment as markKpiValue / #638)
 *   - what text lands in it      → the observed BindingPlan (slideBindingPlan → expandGroups' assignments)
 *   - how wide that text is      → the widths of the box's own typeface (text-measure), inside the box's own margins.
 *     The shared estimate (0.55em a digit) said "3,600万円" wraps where it fits: 9 of 19 such warnings were wrong.
 * Pure logic (R2): no DOM / Tauri.
 */
import type { SlideIR, PlaceholderContent } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo, ThemeFonts } from "./template-loader";
import type { BindingPlan } from "./placeholder-binding";
import { isGroupedSlide } from "./slide-markers";
import { detectGroups, kpiValueSlot } from "./group-layout";
import { DEFAULT_INSETS } from "./text-insets";
import { isCjkCode } from "./draw-target";
import { faceAdvance } from "./text-measure";
import { resolveFontToken } from "./master-remake";

export interface KpiValueOverflow {
  /** The value box the text is bound to. */
  placeholder: PlaceholderInfo;
  /** The value text as bound (paragraphs joined by " / "). */
  text: string;
  /** The box's font size (pt), and the size at which the widest line would fit. */
  fontPt: number;
  fitPt: number;
  /** It fits, with almost no width to spare. */
  tight: boolean;
}

/** An app may set the text a little wider: "4.2 億円" fits by 2% and LibreOffice wraps it. Within this much it is only a hint. */
const SPARE = 1.03;

/** Width (em) of the widest line of `c` in the box's typeface. */
function widestEm(c: PlaceholderContent, ph: PlaceholderInfo, themeFonts?: ThemeFonts): number {
  const face = faceAdvance(resolveFontToken(ph.style.fontName, themeFonts), ph.style.bold);
  const em = (ch: string) => (isCjkCode(ch.charCodeAt(0)) ? 1 : face?.(ch) ?? 0.55);
  return Math.max(...c.paragraphs.map((p) => p.segments.flatMap((s) => [...s.text]).reduce((w, ch) => w + em(ch), 0)));
}

const textOf = (c: PlaceholderContent) => c.paragraphs.map((p) => p.segments.map((s) => s.text).join("")).join(" / ");

/** The KPI value boxes on this slide whose bound value wraps past one line per paragraph. Empty for a
 *  non-grouped slide, a non-kpi layout, or a value that fits — so healthy decks get no new issue. */
export function kpiValueOverflows(slide: SlideIR, layout: LayoutInfo, plan: BindingPlan, themeFonts?: ThemeFonts): KpiValueOverflow[] {
  if (!isGroupedSlide(slide)) return []; // the same gate as slideBindingPlan's group branch
  const shape = detectGroups(layout);
  if (!shape || shape.kind !== "kpi") return [];
  const out: KpiValueOverflow[] = [];
  for (const group of shape.groups) {
    const slot = kpiValueSlot(shape, group, layout);
    const ph = slot && layout.placeholders.find((p) => p.idx === slot.phIdx);
    const content = ph && plan.assignments.find((a) => a.placeholder.idx === ph.idx)?.content.content;
    if (!ph || !content || ph.style.fontSize <= 0 || !textOf(content).trim()) continue;
    const { l, r } = ph.style.insets ?? DEFAULT_INSETS;
    const fitPt = ((ph.style.w - l - r) * 72) / widestEm(content, ph, themeFonts);
    if (fitPt < ph.style.fontSize * SPARE) out.push({ placeholder: ph, text: textOf(content), fontPt: ph.style.fontSize, fitPt, tight: fitPt >= ph.style.fontSize });
  }
  return out;
}
