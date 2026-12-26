/**
 * DocumentRequestDialog.tsx — ADR-0047 D2: an AI asks for a document; the human picks which one, or none. The app's name and
 * its reason are the AI's own words, shown as such. DEFAULT DENY as in CollabApprovalDialog: 渡さない has the focus, and
 * closing (✕ / Esc) is a denial. The AI learns nothing about the open documents before ［許可］.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SharingView } from "../mcp/host-sharing";
import type { ShareableTab } from "./useCollabSharing";

interface Props {
  request: SharingView["requests"][number] | null;
  /** the documents that can be given, the one in front first */
  tabs: ShareableTab[];
  onAnswer: (requestId: string, tabId: string | null) => void;
}

export default function DocumentRequestDialog({ request, tabs, onAnswer }: Props) {
  const { t } = useTranslation();
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const id = request?.requestId;
  // Each request starts from the document in front (adjusted during render, not in an effect).
  const [shownFor, setShownFor] = useState<string | undefined>(undefined);
  if (id !== shownFor) {
    setShownFor(id);
    setPicked(undefined);
  }
  useEffect(() => {
    if (!id) return;
    const onKey = (e: KeyboardEvent): void => { if (e.key === "Escape") onAnswer(id, null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id, onAnswer]);
  if (!request) return null;
  const tab = tabs.find((x) => x.id === picked) ?? tabs[0];
  const deny = () => onAnswer(request.requestId, null);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-void/60 p-6" role="dialog" aria-modal="true" aria-label={t("docRequest.title")}>
      <div key={request.requestId} className="w-[420px] max-w-full bg-canvas border border-edge rounded-lg shadow-2xl p-4 space-y-3 text-sm">
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-fg font-medium">{t("docRequest.title")}</h2>
          <button onClick={deny} className="text-muted hover:text-fg px-1" title={t("docRequest.closeIsDeny")} aria-label={t("docRequest.closeIsDeny")}>✕</button>
        </div>
        <p className="text-fg2 leading-relaxed">{t("docRequest.body", { name: request.name, version: request.version })}</p>
        {request.reason && (
          <div className="rounded-lg bg-field px-3 py-2">
            <p className="text-[11px] text-muted">{t("docRequest.reasonLabel")}</p>
            <p className="text-fg2 wrap-anywhere">{request.reason}</p>
          </div>
        )}
        {tabs.length > 1 ? (
          <label className="block space-y-1">
            <span className="text-xs text-muted">{t("docRequest.pick")}</span>
            <select data-testid="doc-request-pick" value={tab?.id} onChange={(e) => setPicked(e.target.value)} className="w-full px-2 py-1.5 bg-field border border-edge rounded text-fg">
              {tabs.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </select>
          </label>
        ) : (
          <p className="text-fg">{tab ? t("docRequest.theDoc", { title: tab.title }) : t("docRequest.none")}</p>
        )}
        <p className="text-[11px] text-muted leading-relaxed">{t("docRequest.hint")}</p>
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={deny} autoFocus data-default="true" className="px-3 py-1.5 rounded bg-edge hover:bg-surface text-fg text-xs">{t("docRequest.deny")}</button>
          {tab && <button onClick={() => onAnswer(request.requestId, tab.id)} className="px-3 py-1.5 rounded bg-accent hover:bg-accent-hi text-on-accent text-xs font-medium">{t("docRequest.allow")}</button>}
        </div>
      </div>
    </div>
  );
}
