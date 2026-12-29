/** PlaceholderField.tsx — the slide form's input for one piece of slide text (title, body, takeaway, …). */
import type { ClipboardEvent } from "react";
import { useTranslation } from "react-i18next";
import FieldTextarea, { type TextFieldProps } from "./FieldTextarea";
import type { FieldName } from "./placeholder-label";

interface Props extends TextFieldProps {
  name: FieldName;
  /** The slide's layout draws this text nowhere. */
  notDrawn: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  /** Written freely (typed-lines). */
  freeForm?: boolean;
  onPaste?: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
}

export default function PlaceholderField({ notation, contentIdx, text, onText, name, notDrawn, autoFocus, ...input }: Props) {
  const { t } = useTranslation();
  return (
    <div data-notation={notation} data-idx={contentIdx} data-form="edit">
      {/* The template's own name and number only on hover (#990). */}
      <div className="mb-1 text-xs text-fg2 w-fit" title={name.internal}>{name.label}</div>
      <FieldTextarea
        text={text}
        onText={onText}
        rows={name.role === "body" ? 3 : 1}
        label={name.label}
        placeholder={name.role === "sticker" || name.role === "tracker" ? t(`slideForm.roleHint.${name.role}`) : undefined}
        autoFocus={autoFocus}
        {...input}
        className={name.role === "title" ? "font-semibold" : ""}
      />
      {notDrawn && <div className="mt-1 text-[11px] text-warn">{t("slideForm.text.notDrawn", { label: name.label })}</div>}
    </div>
  );
}
