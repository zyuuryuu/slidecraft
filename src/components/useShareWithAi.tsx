/**
 * useShareWithAi.tsx — ADR-0047 D2: 「AI に共有」 in the ✨ AI column. It makes a one-time share code for the document in front and
 * offers the words that carry it: open them in Claude (only typed in — the human sends them), or copy them for any app.
 * Below it, who can use this document now. Taking a permission back is in 「…」 → 許可したアプリ (GrantRows).
 */
import { usersOf } from "./collab-tab-lock";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { SharingView } from "../mcp/host-sharing";
import { lookupAiApps, type AiApp } from "../ipc/ai-apps";
import { openAppLink } from "../ipc/app-link";
import { askLink, loadConnectTarget } from "./connect-targets";
import { shareApp } from "./connect-view";
import type { CollabSharing, ShareTicket } from "./useCollabSharing";

const btn = "px-3 py-1.5 rounded text-xs";
const filled = `${btn} bg-accent hover:bg-accent-hi text-on-accent`;
const plain = `${btn} border border-edge text-fg2 hover:bg-surface`;

interface Ticket extends ShareTicket {
  /** opens the AI app with the words typed in; null = that app has no such link */
  link: string | null;
  app: AiApp;
}

export interface ShareWithAiArgs {
  sharing: Pick<CollabSharing, "activeId" | "canShare" | "share">;
  /** what the host says about its document (undefined = not shared) */
  doc: SharingView["documents"][number] | undefined;
  /** the allowed apps' names, to open the Claude that is in use */
  appNames: readonly string[];
}

/** `section`: who can use this document, and the button (or the words to hand over). `again`: the button once an AI uses it
 *  already — for another conversation; needed less often, so the column folds it away with the asks. */
export function useShareWithAi({ sharing, doc, appNames }: ShareWithAiArgs): { section: ReactNode; again: ReactNode } {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const [openFailed, setOpenFailed] = useState(false);
  // The words are of no use once the code is used up: it was seen waiting on the host, and is not any more.
  const [waiting, setWaiting] = useState(false);
  const reserved = doc?.reserved ?? 0;
  if (ticket && reserved > 0 && !waiting) setWaiting(true);
  if (ticket && ((waiting && reserved === 0) || ticket.tabId !== sharing.activeId)) {
    setTicket(null);
    setWaiting(false);
  }
  const expiresAt = ticket?.expiresAt;
  useEffect(() => {
    if (expiresAt === undefined) return;
    const id = setTimeout(() => setTicket(null), Math.max(0, expiresAt - Date.now()));
    return () => clearTimeout(id);
  }, [expiresAt]);

  const start = async () => {
    setBusy(true);
    const [made, lookup] = await Promise.all([sharing.share(), lookupAiApps()]);
    setBusy(false);
    if (!made) return; // told by useCollabSharing
    const { app, bundled } = shareApp(lookup, loadConnectTarget(), appNames);
    setCopied("idle");
    setOpenFailed(false);
    setWaiting(false);
    setTicket({ ...made, app, link: askLink(app, bundled, made.text) });
  };
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("copied");
    } catch {
      setCopied("failed");
    }
  };

  const users = usersOf(doc?.permissions ?? []).join(t("collabPanel.clientSeparator"));
  const state = users ? t("shareAi.usedBy", { names: users }) : doc ? t("shareAi.waiting") : t("shareAi.notShared");
  const appName = ticket ? t(`connectTargets.app.${ticket.app}`) : "";
  const button = !ticket && sharing.canShare && (
    <button data-testid="share-doc" disabled={busy} onClick={() => void start()} className={`${doc ? plain : filled} disabled:opacity-60`}>
      {t(users ? "shareAi.shareAgain" : "shareAi.share")}
    </button>
  );
  const section = (
    <section data-testid="share-with-ai" className="space-y-1.5">
      <h3 className="text-xs font-medium text-fg">{t("shareAi.title")}</h3>
      <p data-testid="share-state" className="text-[11px] text-muted leading-relaxed">{state}</p>
      {!users && button}
      {ticket && (
        <div data-testid="share-ticket" className="space-y-1.5">
          <p className="px-3 py-2 rounded-lg bg-field text-xs text-fg wrap-anywhere">{ticket.text}</p>
          <div className="flex flex-wrap gap-2">
            {ticket.link && (
              <button className={filled} onClick={async () => setOpenFailed(!(await openAppLink(ticket.link!)))}>{t("connectTargets.openWithAsk", { app: appName })}</button>
            )}
            <button className={ticket.link ? plain : filled} onClick={() => void copy(ticket.text)}>
              {t(copied === "copied" ? "aiHub.copied" : copied === "failed" ? "aiHub.copyFailed" : "shareAi.copy")}
            </button>
          </div>
          {openFailed && <p role="alert" className="text-[11px] text-warn">{t("connectTargets.openFailed", { app: appName })}</p>}
          <p className="text-[11px] text-muted leading-relaxed">{t("shareAi.ticketNote")}</p>
        </div>
      )}
    </section>
  );
  return { section, again: users ? button : null };
}
