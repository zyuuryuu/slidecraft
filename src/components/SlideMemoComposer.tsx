/**
 * SlideMemoComposer.tsx — #862（ADR-0042 D3）: サムネイルのすぐ下に開く、AI 宛ての依頼メモの入力欄。
 * Enter で付ける・Shift+Enter で改行・Esc でやめる。失敗したら文を残して理由の行を出す。
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { isImeKey } from "./ime";
import type { MemoDraft } from "./useMemoDraft";

export default function SlideMemoComposer({ draft, width, onText, onSubmit, onClose }: {
  draft: MemoDraft;
  width: number;
  onText: (text: string) => void;
  onSubmit: (index: number, text: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
    boxRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [draft.id]);

  const { index, text } = draft;
  const canSend = index !== null && !!text.trim() && !sending;
  const submit = async () => {
    if (index === null || !canSend) return;
    setSending(true);
    setFailed(false);
    const ok = await onSubmit(index, text);
    setSending(false);
    setFailed(!ok);
  };
  return (
    // select-text: the list is select-none, which WebKit (the Tauri webviews) also applies to typing in a field.
    <div ref={boxRef} data-testid="slide-memo-composer" style={{ width }} className="shrink-0 select-text p-1.5 space-y-1 rounded border border-accent bg-surface">
      {index === null && <p role="alert" className="text-[10px] text-fg leading-relaxed">{t("slideList.memoSlideGone", { title: draft.title })}</p>}
      <textarea
        ref={inputRef}
        rows={3}
        value={text}
        onChange={(e) => onText(e.target.value)}
        onKeyDown={(e) => {
          if (isImeKey(e.nativeEvent)) return; // the Enter / Esc of a Japanese conversion
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          } else if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void submit();
          }
        }}
        aria-label={t("slideList.memoWrite")}
        placeholder={index === null ? undefined : t("aiHub.memoPlaceholder", { num: index + 1 })}
        className="block w-full resize-none px-1.5 py-1 bg-field border border-edge rounded text-[11px] leading-snug text-fg"
      />
      {failed && <p role="alert" className="text-[10px] text-fg leading-relaxed">{t("slideList.memoFailed")}</p>}
      <div className="flex justify-end gap-1">
        <button type="button" onClick={() => onClose()} className="px-2 py-0.5 rounded text-[11px] bg-field hover:bg-edge text-fg2">{t("slideList.memoCancel")}</button>
        <button type="button" onClick={() => void submit()} disabled={!canSend} className="px-2 py-0.5 rounded text-[11px] bg-accent hover:bg-accent-hi disabled:bg-accent/30 text-on-accent">{t("aiHub.memoAdd")}</button>
      </div>
    </div>
  );
}
