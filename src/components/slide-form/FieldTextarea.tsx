/**
 * FieldTextarea.tsx — the slide form's text input. Grows with its lines; Tab / Shift-Tab indent a bullet line.
 * `bullets`: the text is a list's bare lines, shown with a "• " mark that is added and removed for the user
 * (bullet-display), so no Markdown sign has to be typed.
 */
import { useLayoutEffect, useRef, useState, type ClipboardEvent } from "react";
import { shiftBulletIndent } from "../../engine/bullet-indent-shift";
import { shiftTypedIndent } from "../../engine/typed-lines";
import type { NotationId } from "../../engine/slide-notations";
import { readBullets, showBullets } from "../bullet-display";

/** What a field of one placeholder content receives, and how to rewrite it. */
export interface TextFieldProps {
  notation: NotationId;
  contentIdx: string;
  text: string;
  onText: (text: string) => void;
}

interface Props extends Pick<TextFieldProps, "text" | "onText"> {
  rows?: number;
  label: string;
  placeholder?: string;
  bullets?: boolean;
  /** Written freely (typed-lines): Tab also indents the bullet lines that do not start with `-`. */
  freeForm?: boolean;
  onPaste?: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
  autoFocus?: boolean;
  className?: string;
}

export const INPUT = "block w-full px-2 py-1.5 bg-field border border-edge rounded text-sm text-fg focus:outline-none focus:border-accent";

/** Lines with nothing on them are not items: they live only here, while the user is typing. */
const items = (text: string) => text.split("\n").filter((l) => l.trim() !== "").join("\n");

export default function FieldTextarea({ text, onText, rows = 1, label, placeholder, bullets = false, freeForm, onPaste, autoFocus, className = "" }: Props) {
  const [draft, setDraft] = useState(text);
  const [, setRewrites] = useState(0);
  // The draft counts only while it still says what the slide says (undo, AI edits, a reorder replace it).
  const bare = bullets && items(draft) === text ? draft : text;
  // While an IME is composing (日本語入力), the box shows exactly what it typed: rewriting the text or moving the
  // caret in the middle would break the conversion. The marks are put in once it is confirmed.
  const [composing, setComposing] = useState<string>();
  const shown = bullets ? (bare === "" ? "" : showBullets(bare)) : text;
  // Where the caret belongs after a rewrite. Set in the same commit as the text: a later frame would be too late
  // for the next key (rewriting the value sends the caret to the end).
  const box = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<[number, number]>(undefined);
  useLayoutEffect(() => {
    if (caret.current) box.current?.setSelectionRange(...caret.current);
    caret.current = undefined;
  });
  const write = (raw: string, start: number, end: number) => {
    if (!bullets) return onText(raw);
    const next = readBullets(raw, start);
    const last = readBullets(raw, end);
    caret.current = [next.caret, last.caret];
    setDraft(next.value);
    setRewrites((n) => n + 1); // render even when the text comes out the same, or the caret would not be put back
    if (items(next.value) !== text) onText(items(next.value));
  };
  return (
    <textarea
      ref={box}
      aria-label={label}
      placeholder={placeholder}
      value={composing ?? shown}
      autoFocus={autoFocus}
      onPaste={onPaste}
      onCompositionEnd={(e) => {
        if (composing === undefined) return;
        const el = e.currentTarget;
        setComposing(undefined);
        write(el.value, el.selectionStart, el.selectionEnd);
      }}
      onChange={(e) => bullets && (e.nativeEvent as InputEvent).isComposing ? setComposing(e.target.value) : write(e.target.value, e.target.selectionStart, e.target.selectionEnd)}
      onKeyDown={(e) => {
        // Tab/Shift-Tab on a bullet line shift its nesting level (#201), same as the
        // Markdown editor, instead of moving focus off the field.
        if (e.key !== "Tab" || e.nativeEvent.isComposing) return;
        const el = e.currentTarget;
        const src = bullets ? shown.replace(/^(\s*)• /gm, "$1- ") : shown;
        const result = shiftBulletIndent(src, el.selectionStart, el.selectionEnd, e.shiftKey)
          ?? (freeForm ? shiftTypedIndent(src, el.selectionStart, el.selectionEnd, e.shiftKey) : null);
        if (!result) return;
        e.preventDefault();
        const { selectionStart, selectionEnd } = result;
        if (bullets) return write(result.text.replace(/^(\s*)- /gm, "$1• "), selectionStart, selectionEnd);
        caret.current = [selectionStart, selectionEnd];
        onText(result.text);
      }}
      rows={Math.max(rows, (composing ?? shown).split("\n").length)}
      className={`${INPUT} resize-y ${className}`}
    />
  );
}
