/** MdFormField.tsx — one input of the generated form (prototype): a line, free text, a `• ` list, code or a tick. */
import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useFieldLabel } from "./use-field-label";
import type { MdField } from "../engine/md-form";
import { shiftBulletIndent } from "../engine/bullet-indent-shift";
import { readBullets, showBullets } from "./bullet-display";
import type { MdFormState } from "./useMdForm";

const BOX = "w-full px-2 py-1.5 bg-field border rounded text-sm text-fg outline-none focus:border-accent";

interface Props { state: MdFormState; field: MdField; strong?: boolean; autoFocus?: boolean; bare?: boolean; label?: string }

export default function MdFormField({ state, field, strong, autoFocus, bare, label: given }: Props) {
  const { t } = useTranslation();
  const label = useFieldLabel();
  const name = given ?? label(field);
  const held = state.held[field.id];
  const value = state.valueOf(field);
  const cls = `${BOX} ${held ? "border-warn" : "border-edge"} ${strong ? "font-semibold" : ""}`;
  const common = {
    "aria-label": name, "aria-invalid": !!held, "data-md-field": field.id, autoFocus,
    onFocus: () => state.focus(field), onBlur: () => state.blur(),
  };
  if (field.kind === "check") {
    return (
      <input type="checkbox" aria-label={name} data-md-field={field.id} checked={value !== ""} className="accent-accent"
        onChange={(e) => { const v = e.target.checked ? "x" : ""; state.type(field, v); state.blur(); }} />
    );
  }
  const caption = field.kind === "bullets" ? t("mdForm.perLine", { label: name }) : name;
  return (
    <label className="block min-w-0">
      {!bare && <span className="block mb-0.5 text-[11px] text-muted">{caption}</span>}
      {field.kind === "line" ? (
        <input {...common} type="text" value={value} readOnly={field.locked} title={field.locked ? t("mdForm.mergedCell") : undefined}
          onChange={(e) => state.type(field, e.target.value)} className={`${cls} ${field.locked ? "text-faint" : ""}`} />
      ) : field.kind === "bullets" ? (
        <BulletBox common={common} value={value} className={cls} onValue={(v) => state.type(field, v)} />
      ) : (
        <textarea {...common} value={value} spellCheck={field.kind !== "code"} rows={Math.min(16, Math.max(2, value.split("\n").length))}
          onChange={(e) => state.type(field, e.target.value)}
          className={`${cls} field-sizing-content resize-y leading-relaxed ${field.kind === "code" ? "font-mono text-xs max-h-80" : ""}`} />
      )}
      {held && <span role="alert" className="block mt-1 text-[11px] text-warn">⚠ {t(held.reason === "unwritable" ? "mdForm.unwritable" : "mdForm.breaksStructure")}</span>}
    </label>
  );
}

function BulletBox({ common, value, className, onValue }: { common: object; value: string; className: string; onValue: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  const shown = showBullets(value);
  useLayoutEffect(() => {
    if (caret.current === null || !ref.current) return;
    ref.current.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });
  return (
    <textarea {...common} ref={ref} value={shown} rows={Math.max(2, shown.split("\n").length)}
      onChange={(e) => {
        const r = readBullets(e.target.value, e.target.selectionStart);
        // Only move the caret when the marks changed the text: an IME composition must be left alone.
        if (showBullets(r.value) !== e.target.value) caret.current = r.caret;
        onValue(r.value);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Tab") return;
        const el = e.currentTarget;
        const r = shiftBulletIndent(shown.replace(/^(\s*)•/gm, "$1-"), el.selectionStart, el.selectionEnd, e.shiftKey);
        if (!r) return;
        e.preventDefault();
        caret.current = r.selectionStart;
        onValue(r.text.replace(/^(\s*)- /gm, "$1"));
      }}
      className={`${className} field-sizing-content resize-y leading-relaxed`} />
  );
}
