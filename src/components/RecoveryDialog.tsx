/**
 * RecoveryDialog — after a crash: "documents that were not saved are still here", with bring back / throw away.
 * Bring back has the focus. There is no third way out: closing the app here keeps the copies for the next start.
 */
import { useTranslation } from "react-i18next";
import type { Recovery } from "./useRecovery";

export default function RecoveryDialog({ offer, restore, discard }: Recovery) {
  const { t, i18n } = useTranslation();
  if (!offer) return null;
  const when = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-void/60 p-6" role="dialog" aria-modal="true" aria-label={t("recovery.title")}>
      <div className="w-[460px] max-w-full max-h-full overflow-auto bg-canvas border border-edge rounded-lg shadow-2xl p-4 space-y-3 text-sm">
        <h2 className="text-fg font-medium">{t("recovery.title")}</h2>
        <p className="text-fg2 leading-relaxed">{t("recovery.body")}</p>
        <ul className="space-y-1">
          {offer.map((c) => (
            <li key={c.file} className="flex items-baseline justify-between gap-3 px-3 py-2 rounded bg-surface">
              <span className="min-w-0 truncate text-fg" title={c.filePath ?? undefined}>{c.title || t("controller.untitledDoc")}</span>
              <span className="shrink-0 text-xs text-muted">{when.format(c.at)}</span>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between gap-2 pt-1">
          <button onClick={() => void discard()} className="px-3 py-1.5 rounded bg-edge hover:bg-surface text-fg text-xs">{t("recovery.discard")}</button>
          <button onClick={() => void restore()} autoFocus className="px-3 py-1.5 rounded bg-accent hover:bg-accent-hi text-on-accent text-xs font-medium">{t("recovery.restore")}</button>
        </div>
      </div>
    </div>
  );
}
