/**
 * ColumnWidths.tsx — the width of each `<!-- col -->` column in % (ADR-0056). An empty field is left to the app: its
 * placeholder shows what it gets beside the written ones, or "自動". On a layout whose columns cannot move the fields
 * are off and the reason is shown, except for clearing a width that is already written.
 */
import { useTranslation } from "react-i18next";
import { COL_WIDTH_MAX, COL_WIDTH_MIN } from "../../engine/md-separators";
import { columnPercents, readColumnWidth, setColumnWidth, widthBlock, widthColumns, type SlideContext } from "../../engine/slide-settings";
import type { SlideIR } from "../../engine/slide-schema";
import { FORM_INPUT } from "./form-styles";
import { useDraft } from "./use-draft";

interface WidthFieldProps {
  label: string;
  value: number | null;
  placeholder: string;
  disabled: boolean;
  onWidth: (width: number | null) => void;
}

function WidthField({ label, value, placeholder, disabled, onWidth }: WidthFieldProps) {
  const { t } = useTranslation();
  const draft = useDraft(value === null ? "" : String(value), (text) => {
    const width = readColumnWidth(text);
    if (width === undefined) return null;
    if (width !== value) onWidth(width);
    return width === null ? "" : String(width);
  });
  return (
    <span className="flex flex-col gap-0.5">
      <label className="flex items-center gap-1 text-[11px] text-muted">
        {label}
        <input
          type="text"
          inputMode="decimal"
          value={draft.text}
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={draft.refused}
          onChange={(e) => draft.onText(e.target.value)}
          onBlur={draft.reset}
          className={`${FORM_INPUT} w-14 text-right disabled:opacity-50`}
        />
        %
      </label>
      {draft.refused && <span role="alert" className="text-[11px] text-warn">{t("slideForm.settings.widthRange", { min: COL_WIDTH_MIN, max: COL_WIDTH_MAX })}</span>}
    </span>
  );
}

export default function ColumnWidths({ slide, context, onChange }: { slide: SlideIR; context?: SlideContext; onChange: (updated: SlideIR) => void }) {
  const { t } = useTranslation();
  const count = widthColumns(slide);
  if (count === 0) return null;
  const blocked = widthBlock(slide, context);
  const percents = blocked ? undefined : columnPercents(slide);
  return (
    <div data-notation="columnWidths" data-form="edit" role="group" aria-label={t("slideForm.settings.widths")} className="flex flex-col gap-1">
      <span className="text-xs text-fg2">{t("slideForm.settings.widths")}</span>
      <div className="flex flex-wrap gap-3">
        {Array.from({ length: count }, (_, i) => {
          const value = slide.columnWidths?.[i] ?? null;
          return (
            <WidthField
              key={i}
              label={t("slideForm.settings.widthColumn", { n: i + 1 })}
              value={value}
              placeholder={percents ? String(percents[i]) : t("slideForm.settings.widthAuto")}
              disabled={!!blocked && value === null}
              onWidth={(width) => onChange(setColumnWidth(slide, i + 1, width))}
            />
          );
        })}
      </div>
      <span className="text-[11px] text-muted">{blocked ? t(`slideForm.settings.widthBlocked.${blocked}`) : t("slideForm.settings.widthHint")}</span>
    </div>
  );
}
