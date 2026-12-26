/**
 * SettingsSection.tsx — the slide form's slide-level settings: arrange, chapter start, statement / quote,
 * current steps, speaker notes, table of contents. Each one the slide uses is shown as a line for now;
 * the switches and the notes input are #992.
 */
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { SlideIR } from "../../engine/slide-schema";
import { slideNotations, type NotationId } from "../../engine/slide-notations";
import { paragraphsToText } from "../../engine/field-text";
import GuideRow from "./GuideRow";
import type { SectionProps } from "./section";

const SETTINGS = ["arrange", "section", "statement", "quote", "currentSteps", "notes", "toc"] as const satisfies readonly NotationId[];
type Setting = (typeof SETTINGS)[number];
const isSetting = (id: NotationId): id is Setting => (SETTINGS as readonly NotationId[]).includes(id);

function detail(slide: SlideIR, id: Setting, t: TFunction): string {
  switch (id) {
    case "arrange": return slide.arrange ? t(`slideForm.settings.arrangeValue.${slide.arrange}`) : "";
    case "currentSteps": return t("slideForm.settings.currentStepsValue", { steps: (slide.currentSteps ?? []).join(", ") });
    case "notes": return paragraphsToText(slide.notes ?? []).split("\n").find((l) => l.trim()) ?? "";
    default: return t(`slideForm.settings.${id}Value`);
  }
}

export default function SettingsSection({ slide, onEditMarkdown }: SectionProps) {
  const { t } = useTranslation();
  return (
    <>
      {slideNotations(slide).map((u) => isSetting(u.id) && (
        <GuideRow key={u.id} use={u} label={t(`slideForm.settings.${u.id}`)} detail={detail(slide, u.id, t)} onEditMarkdown={onEditMarkdown} />
      ))}
    </>
  );
}
