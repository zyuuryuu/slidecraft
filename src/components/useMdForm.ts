/**
 * useMdForm.ts — the state behind MdAutoForm (prototype): which Markdown the form is drawn from, what is being
 * typed, and what could not be written.
 *
 * While a field has the focus the form stays the one it was when typing began, so a field never disappears or
 * changes its kind under the caret (`6本` → `` → `8本`); the shape is read again when the focus leaves.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { detectMdForm, setMdField, type MdField, type MdForm } from "../engine/md-form";

export interface Held { draft: string; reason: "unwritable" | "breaks-structure" }

export interface MdFormState {
  form: MdForm;
  valueOf: (f: MdField) => string;
  held: Record<string, Held>;
  focus: (f: MdField) => void;
  type: (f: MdField, value: string) => void;
  blur: () => void;
  /** A button's edit: applied at once, on the form as it is now. */
  apply: (edit: (form: MdForm) => string) => void;
}

export function useMdForm(md: string, onChange: (md: string) => void): MdFormState {
  const [text, setText] = useState(md);
  const [prevMd, setPrevMd] = useState(md);
  const [session, setSession] = useState<{ id: string; form: MdForm; draft: string } | null>(null);
  const [held, setHeld] = useState<Record<string, Held>>({});
  const latest = useRef(md); // the newest text, also between renders (blur → focus of the next field)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => { onChangeRef.current = onChange; });

  // Reflect outside changes (undo, AI) when nothing is being typed — same pattern as SlideMarkdownEditor.
  if (md !== prevMd) {
    setPrevMd(md);
    if (!session) { setText(md); setHeld({}); }
  }
  useEffect(() => { latest.current = text; }, [text]);

  const flush = (): boolean => {
    if (!timer.current) return false;
    clearTimeout(timer.current);
    timer.current = null;
    onChangeRef.current(latest.current);
    return true;
  };
  // Leaving the slide mid-word must not lose the last keystrokes.
  useEffect(() => () => {
    if (timer.current) { clearTimeout(timer.current); onChangeRef.current(latest.current); }
  }, []);

  const detected = useMemo(() => detectMdForm(text), [text]);
  const form = session?.form ?? detected;

  return {
    form,
    held,
    valueOf: (f) => (session?.id === f.id ? session.draft : held[f.id]?.draft ?? f.value),
    focus: (f) => {
      if (session?.id === f.id) return;
      setSession({ id: f.id, form: detectMdForm(latest.current), draft: held[f.id]?.draft ?? f.value });
    },
    type: (f, value) => {
      const base = session?.id === f.id ? session.form : detectMdForm(latest.current);
      setSession({ id: f.id, form: base, draft: value });
      const r = setMdField(base, f.id, value);
      if (!r.ok) { setHeld((h) => ({ ...h, [f.id]: { draft: value, reason: r.reason } })); return; }
      setHeld((h) => { const rest = { ...h }; delete rest[f.id]; return rest; });
      latest.current = r.md;
      setText(r.md);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, 300);
    },
    blur: () => {
      setSession(null);
      // Nothing waiting → the document already has our text (maybe normalized): show the document's.
      if (!flush() && Object.keys(held).length === 0) { latest.current = md; setText(md); }
    },
    apply: (edit) => {
      flush();
      const next = edit(detectMdForm(latest.current));
      setSession(null);
      setHeld({});
      if (next === latest.current) return;
      latest.current = next;
      setText(next);
      onChangeRef.current(next);
    },
  };
}
