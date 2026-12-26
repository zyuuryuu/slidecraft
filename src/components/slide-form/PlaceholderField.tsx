/** PlaceholderField.tsx — the slide form's input for one layout placeholder (title, body, takeaway, …). */
import FieldTextarea, { type TextFieldProps } from "./FieldTextarea";

export default function PlaceholderField({ notation, contentIdx, text, onText, phIdx, label }: TextFieldProps & { phIdx: string; label: string }) {
  return (
    <div data-notation={notation} data-idx={contentIdx} data-form="edit">
      <label className="text-[10px] uppercase tracking-wider text-faint">
        {label}
        <span className="text-dim ml-1">(idx {phIdx})</span>
      </label>
      <FieldTextarea text={text} onText={onText} rows={phIdx === "1" || phIdx === "2" ? 6 : 2} placeholder={label} />
    </div>
  );
}
