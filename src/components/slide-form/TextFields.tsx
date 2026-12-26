/**
 * TextFields.tsx — the slide form's text inputs: one per layout placeholder (PlaceholderField), or one per
 * group on a card / step / KPI / comparison slide (GroupField). This file decides WHICH fields there are. Text the slide carries that gets NO input here (its box is taken by
 * a visual, or the layout has no box for it) is listed as a GuideRow instead of disappearing (#989).
 */
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { buildFieldMap, applyFieldEdit } from "../../engine/placeholder-binding";
import { visualOccupancy } from "../../engine/visual-placement";
import { groupEditorPlan } from "../../engine/group-binding";
import { paragraphsToText, textToParagraphs } from "../../engine/field-text";
import { slideNotations, textNotation } from "../../engine/slide-notations";
import { fieldRowName, isFieldIdx } from "../../engine/field-rows";
import GroupField from "./GroupField";
import GuideRow from "./GuideRow";
import PlaceholderField from "./PlaceholderField";
import { placeholderLabel } from "./placeholder-label";
import type { SectionProps } from "./section";

export default function TextFields({ slide, layout, onChange, onEditMarkdown }: SectionProps) {
  const { t } = useTranslation();
  // ── Update a specific placeholder ──
  const updatePlaceholder = useCallback(
    (idx: string, text: string) => {
      // Clearing a field DROPS its placeholder (applyFieldEdit) instead of leaving an empty paragraph.
      const newPlaceholders = applyFieldEdit(slide.placeholders, idx, textToParagraphs(text));
      onChange({ ...slide, placeholders: newPlaceholders });
    },
    [slide, onChange],
  );

  // The field map: a VERIFIED 1:1 between the layout's editable placeholders and the content idxs
  // this editor reads/writes. Each field owns exactly one content slot, so editing one can NEVER
  // touch another (no bleed), and what you type role-binds back to that placeholder (buildFieldMap
  // proves both, for every bundled template). Auto slide-number placeholders are excluded. With no
  // template loaded, fall back to the slide's own placeholders (identity map).
  // A GROUPED slide (card/step/kpi) edits ONE field per group (content idx 1..N = the group's
  // "### 見出し\n本文" markdown) instead of buildFieldMap over the layout's many per-group cells. Meta
  // (title/date/…) still uses buildFieldMap on the NON-group placeholders. Non-grouped slides keep the
  // full buildFieldMap 1:1 path unchanged.
  const groupPlan = layout ? groupEditorPlan(slide, layout) : null;
  const groupN = groupPlan
    ? Math.max(groupPlan.columns, slide.placeholders.filter((c) => /^[1-9]$/.test(c.idx)).length)
    : 0;
  const fields = groupPlan
    ? [
        ...buildFieldMap(slide, groupPlan.metaPhs),
        ...Array.from({ length: groupN }, (_, k) => ({ phIdx: String(k + 1), contentIdx: String(k + 1) })),
      ]
    : layout
      ? buildFieldMap(slide, layout.placeholders)
      : slide.placeholders.map((p) => ({ phIdx: p.idx, contentIdx: p.idx }));

  // The placeholders a visual takes over (every visual, #392 段 3 — not only the first of each kind): the
  // SAME placement the preview + export use (visualOccupancy, R8). A text field there would sit OVER the
  // visual and what you type would be hidden on export. A behind image occupies none (body stays editable).
  const visualIdx = new Set(layout ? visualOccupancy(slide, layout.placeholders).keys() : []);
  const shown = fields.filter((f) => !visualIdx.has(f.phIdx));
  // What the slide carries but no input above edits. slideNotations lists every non-blank placeholder text.
  const editable = new Set(shown.map((f) => f.contentIdx));
  const hidden = slideNotations(slide).filter((u) => u.idx !== undefined && !editable.has(u.idx));
  const hiddenText = (idx: string) => {
    const text = paragraphsToText(slide.placeholders.find((p) => p.idx === idx)?.paragraphs || []);
    const line = text.split("\n").find((l) => l.trim()) ?? "";
    return isFieldIdx(idx) ? `${fieldRowName(idx)}: ${line}` : line;
  };

  return (
    <>
      {/* One per field-map slot, reading/writing its own content idx (1:1). For a grouped slide, idx 1..N
          are GROUP fields (### 見出し + 本文); meta fields stay buildFieldMap. */}
      {shown.map(({ phIdx, contentIdx }) => {
        const field = {
          notation: textNotation(slide, contentIdx),
          contentIdx,
          text: paragraphsToText(slide.placeholders.find((p) => p.idx === contentIdx)?.paragraphs || []),
          onText: (text: string) => updatePlaceholder(contentIdx, text),
        };
        return groupPlan && /^[1-9]$/.test(phIdx)
          ? <GroupField key={phIdx} {...field} n={Number(phIdx)} over={Number(phIdx) > groupPlan.columns} />
          : <PlaceholderField key={phIdx} {...field} phIdx={phIdx} label={placeholderLabel(phIdx, layout)} />;
      })}
      {hidden.map((u) => (
        <GuideRow key={`hidden-${u.idx}`} use={u} label={t("slideForm.text.noField")} detail={hiddenText(u.idx!)} onEditMarkdown={onEditMarkdown} />
      ))}
    </>
  );
}
