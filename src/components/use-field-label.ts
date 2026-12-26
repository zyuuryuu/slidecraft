/** use-field-label.ts — a generated form field's label in the UI language, or the manuscript's own word. */
import { useTranslation } from "react-i18next";
import type { MdField } from "../engine/md-form";

export function useFieldLabel(): (f: MdField) => string {
  const { t } = useTranslation();
  return (f) => ("key" in f.label ? t(`mdForm.label.${f.label.key}`) : f.label.text);
}
