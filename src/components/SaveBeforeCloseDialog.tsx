/**
 * SaveBeforeCloseDialog — "save the changes to 〈title〉?" with save / don't save / cancel (#1033; useCloseGuard asks).
 * Save has the focus (Enter keeps the work); Esc cancels the close, and only that — the capture + stop keeps the same
 * key press from also closing whatever dialog is open underneath.
 */
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import type { CloseAnswer, CloseAsk } from "./useCloseGuard";

export default function SaveBeforeCloseDialog({ ask, onAnswer }: { ask: CloseAsk | null; onAnswer: (a: CloseAnswer) => void }) {
  const { t } = useTranslation();
  useEffect(() => {
    if (!ask) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onAnswer("cancel");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [ask, onAnswer]);
  if (!ask) return null;
  const title = t("closeGuard.title", { name: ask.title });
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-void/60 p-6" role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-[440px] max-w-full bg-canvas border border-edge rounded-lg shadow-2xl p-4 space-y-3 text-sm">
        <h2 className="text-fg font-medium break-words">{title}</h2>
        <p className="text-fg2 leading-relaxed">{ask.slideCount > 0 ? t("closeGuard.body", { count: ask.slideCount }) : t("closeGuard.bodyDraft")}</p>
        <div className="flex items-center justify-between gap-2 pt-1">
          <button onClick={() => onAnswer("discard")} className="px-3 py-1.5 rounded bg-edge hover:bg-surface text-fg text-xs">{t("closeGuard.discard")}</button>
          <div className="flex gap-2">
            <button onClick={() => onAnswer("cancel")} className="px-3 py-1.5 rounded bg-edge hover:bg-surface text-fg text-xs">{t("closeGuard.cancel")}</button>
            <button key={ask.title} onClick={() => onAnswer("save")} autoFocus className="px-3 py-1.5 rounded bg-accent hover:bg-accent-hi text-on-accent text-xs font-medium">{t("closeGuard.save")}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
