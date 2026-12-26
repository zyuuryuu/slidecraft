/** GroupField.tsx — the slide form's input for one group (card / step / KPI / comparison): its "### 見出し\n本文". */
import { useTranslation } from "react-i18next";
import FieldTextarea, { type TextFieldProps } from "./FieldTextarea";

/** `over` = the layout has no cell for this group, so it is not exported. */
export default function GroupField({ notation, contentIdx, text, onText, n, over }: TextFieldProps & { n: number; over: boolean }) {
  const { t } = useTranslation();
  return (
    <div data-notation={notation} data-idx={contentIdx} data-form="edit">
      <label className={`text-[10px] uppercase tracking-wider ${over ? "text-danger-soft" : "text-faint"}`}>
        {`${t("slideEditor.group", { n })}${over ? ` ${t("slideEditor.groupOverflow")}` : ""}`}
      </label>
      <FieldTextarea text={text} onText={onText} rows={4} placeholder={t("slideEditor.groupPlaceholder")} />
    </div>
  );
}
