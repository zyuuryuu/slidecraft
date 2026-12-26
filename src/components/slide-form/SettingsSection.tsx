/**
 * SettingsSection.tsx — the slide form's slide-level settings (#992): arrange, chapter start, statement / quote
 * and speaker notes, folded under one heading that is open when the slide uses any of them. What a change does
 * to the slide, and when a choice has no effect, is engine/slide-settings.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { slideNotations, type NotationId } from "../../engine/slide-notations";
import { slideMarker } from "../../engine/slide-markers";
import { paragraphsToText } from "../../engine/field-text";
import { arrangeBlock, setArrange, setNotes, setSectionBreak, setSlideStyle, styleBlock } from "../../engine/slide-settings";
import FieldTextarea from "./FieldTextarea";
import GuideRow from "./GuideRow";
import SettingChoice from "./SettingChoice";
import type { SectionProps } from "./section";

const FOLDED: readonly NotationId[] = ["arrange", "section", "statement", "quote", "notes"];

export default function SettingsSection({ slide, context, onChange, onEditMarkdown }: SectionProps) {
  const { t } = useTranslation();
  const uses = slideNotations(slide);
  const used = uses.some((u) => FOLDED.includes(u.id));
  // Opens when the slide starts using a setting (also from an AI edit or undo); never folds by itself, so
  // clearing the notes to rewrite them does not take the field away.
  const [open, setOpen] = useState(used);
  const [wasUsed, setWasUsed] = useState(used);
  if (used !== wasUsed) {
    setWasUsed(used);
    if (used) setOpen(true);
  }

  const toc = uses.find((u) => u.id === "toc");
  // A contents slide is only its `<!-- toc -->` line: no setting would be kept.
  if (toc) return <GuideRow use={toc} label={t("slideForm.settings.toc")} detail={t("slideForm.settings.tocValue")} onEditMarkdown={onEditMarkdown} />;

  const current = uses.find((u) => u.id === "currentSteps");
  const arrangeReason = (mode: "stack" | "fill") => {
    const b = arrangeBlock(slide, mode, context);
    return b && t(`slideForm.settings.arrangeBlocked.${b.code}`, { n: b.code === "layoutBodies" ? b.bodies : 0 });
  };
  const styleReason = (style: "statement" | "quote") => {
    const b = styleBlock(slide, style, context);
    return b && t(`slideForm.settings.styleBlocked.${b}`, { style: t(`slideForm.settings.styleValue.${style}`) });
  };
  const marker = slideMarker(slide);

  return (
    <>
      {current && (
        <GuideRow use={current} label={t("slideForm.settings.currentSteps")} detail={t("slideForm.settings.currentStepsValue", { steps: (slide.currentSteps ?? []).join(", ") })} onEditMarkdown={onEditMarkdown} />
      )}
      <div data-section="settings" className="border border-edge rounded">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="w-full flex items-center gap-2 px-2 py-1.5 text-left text-xs group">
          <span className="text-fg2 shrink-0">{t("slideForm.settings.title")}</span>
          <span className="flex-1 min-w-0 truncate text-right text-[11px] text-muted">{open ? "" : t("slideForm.settings.summary")}</span>
          <span className="shrink-0 text-dim group-hover:text-fg2">{open ? "▾" : "▸"}</span>
        </button>
        {open && (
          <div className="px-2 pb-2 flex flex-col gap-3">
            <SettingChoice
              notation="arrange"
              label={t("slideForm.settings.arrange")}
              value={slide.arrange ?? "side"}
              choices={[
                { value: "side", label: t("slideForm.settings.arrangeValue.side") },
                { value: "stack", label: t("slideForm.settings.arrangeValue.stack"), blocked: arrangeReason("stack") },
                { value: "fill", label: t("slideForm.settings.arrangeValue.fill"), blocked: arrangeReason("fill") },
              ]}
              onPick={(v) => onChange(setArrange(slide, v === "side" ? undefined : v))}
            />
            <SettingChoice
              notation={marker ?? "statement"}
              label={t("slideForm.settings.style")}
              value={marker ?? "normal"}
              choices={[
                { value: "normal", label: t("slideForm.settings.styleValue.normal") },
                { value: "statement", label: t("slideForm.settings.styleValue.statement"), blocked: styleReason("statement") },
                { value: "quote", label: t("slideForm.settings.styleValue.quote"), blocked: styleReason("quote") },
              ]}
              onPick={(v) => onChange(setSlideStyle(slide, v === "normal" ? undefined : v))}
            />
            <label data-notation="section" data-form="edit" className="flex items-center gap-1.5 text-xs text-fg2 cursor-pointer">
              <input type="checkbox" checked={!!slide.sectionBreak} onChange={(e) => onChange(setSectionBreak(slide, e.target.checked))} />
              {t("slideForm.settings.section")}
            </label>
            <label data-notation="notes" data-form="edit" className="text-xs text-fg2">
              {t("slideForm.settings.notes")}
              <FieldTextarea text={paragraphsToText(slide.notes ?? [])} onText={(text) => onChange(setNotes(slide, text))} rows={4} placeholder={t("slideForm.settings.notesPlaceholder")} />
            </label>
          </div>
        )}
      </div>
    </>
  );
}
