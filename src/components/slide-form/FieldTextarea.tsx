/** FieldTextarea.tsx — the slide form's multi-line text input (Tab / Shift-Tab indent a bullet line). */
import { shiftBulletIndent } from "../../engine/bullet-indent-shift";
import type { NotationId } from "../../engine/slide-notations";

/** What PlaceholderField and GroupField receive: one placeholder content and how to rewrite it. */
export interface TextFieldProps {
  notation: NotationId;
  contentIdx: string;
  text: string;
  onText: (text: string) => void;
}

export default function FieldTextarea({ text, onText, rows, placeholder }: Pick<TextFieldProps, "text" | "onText"> & { rows: number; placeholder: string }) {
  return (
    <textarea
      value={text}
      onChange={(e) => onText(e.target.value)}
      onKeyDown={(e) => {
        // Tab/Shift-Tab on a bullet line shift its nesting level (#201), same as the
        // Markdown editor, instead of moving focus off the field.
        if (e.key !== "Tab") return;
        const el = e.currentTarget;
        const result = shiftBulletIndent(text, el.selectionStart, el.selectionEnd, e.shiftKey);
        if (!result) return;
        e.preventDefault();
        onText(result.text);
        requestAnimationFrame(() => {
          el.selectionStart = result.selectionStart;
          el.selectionEnd = result.selectionEnd;
        });
      }}
      rows={rows}
      className="w-full mt-0.5 px-2 py-1.5 bg-field border border-edge rounded text-sm text-fg font-mono resize-y"
      placeholder={placeholder}
    />
  );
}
