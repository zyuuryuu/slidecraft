/**
 * GuideRow.tsx — #989: one line for something the slide has but the form cannot edit yet: what it is, a hint
 * of its content, and a button to its place in the Markdown. When a section gains a real input for a
 * notation, it renders that (`data-form="edit"`) instead of this row.
 */
import { useTranslation } from "react-i18next";
import type { NotationUse } from "../../engine/slide-notations";
import type { SectionProps } from "./section";

interface GuideRowProps extends Pick<SectionProps, "onEditMarkdown"> {
  use: NotationUse;
  label: string;
  detail?: string;
}

export default function GuideRow({ use, label, detail, onEditMarkdown }: GuideRowProps) {
  const { t } = useTranslation();
  return (
    <div
      data-notation={use.id}
      data-figure={use.figure}
      data-idx={use.idx}
      data-form="guide"
      className="border border-edge rounded px-2 py-1.5 flex items-center gap-2 text-xs"
    >
      <span className="text-fg2 shrink-0">{label}</span>
      <span className="flex-1 min-w-0 truncate text-muted" title={detail}>{detail}</span>
      <button
        type="button"
        onClick={() => onEditMarkdown?.(use)}
        title={t("slideForm.guide.editTitle")}
        className="shrink-0 px-2 py-1 rounded border border-edge bg-field text-fg2 hover:border-accent/60"
      >
        {t("slideForm.guide.edit")}
      </button>
    </div>
  );
}
