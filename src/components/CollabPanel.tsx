/**
 * CollabPanel.tsx — the 協働 surface, in two layers (#689, #952):
 *  - top: ONE status line (協働中 / AI 待ち / 停止中 …, the allowed clients, 承認待ち N 件). 停止 and 接続の設定 are in its
 *    single 「…」 menu; 再開 is a button, because a stopped host needs that next step.
 *  - bottom: CollabSetup. Never connected → the connect step is simply there, and 「…」 appears only after つなぐ was pressed.
 *    Connected once → opened from 「…」 (collab-panel-view.ts decides 「一度つないだか」).
 * What is locked while collaborating, and why, is said ONCE in the notice slot (NoticeSlot, #689) — not here.
 * 「協働中か」 comes from collabEditLocked only (collab-lock.ts, R8).
 */
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CollabStatus } from "../ipc/collab-projection";
import type { GrantView } from "../mcp/host-approval";
import { collabEditLocked } from "./collab-lock";
import { collabEverConnected, collabSetupDecidable, collabStatusView, loadConnectTried, saveConnectTried } from "./collab-panel-view";
import { BarMenuContent, BarMenuItem } from "./BarMenu";
import { DropdownMenu, DropdownMenuTrigger } from "./ui/dropdown-menu";
import CollabSetup from "./CollabSetup";

export { AdvancedHttp, ClientGrantList } from "./CollabSetup";

interface CollabPanelProps {
  /** When embedded in the AI hub's 協働 tab: render body-only (no floating card, no own header/close). */
  embedded?: boolean;
  onClose: () => void;
  available: boolean;
  status: CollabStatus;
  url?: string;
  token?: string;
  hostJsonPath?: string;
  error?: string;
  onStart: () => void;
  onStop: () => void;
  /** #727 (ADR-0040 D1): an allowed AI has started calling (= collaborating, edit-locked). The host itself runs
   *  from app launch, so `connected` without this means "waiting for an AI". */
  aiActive?: boolean;
  /** #727 (D3-5): the clients the human allowed, each revocable. Omitted → the list is hidden. */
  grants?: GrantView[];
  onRevoke?: (key: string) => void;
  /** #689 review a: false while the allowed clients are still being read (keychain → host) — the setup fold is not
   *  decided until then (no open-then-fold flicker at launch). Omitted → read. */
  grantsRead?: boolean;
  /** #689: AI clients waiting for [許可] (the decision is the approval dialog) — shown in the status line. */
  pendingCount?: number;
  /** #407: whether the view follows (jumps to + flashes) the AI's edits. Omitted → toggle hidden. */
  followAi?: boolean;
  onFollowAiChange?: (v: boolean) => void;
  /** What the panel is for once connected (the asks / the AI's changes); replaced by 接続の設定 while that is open. */
  children?: ReactNode;
}

export default function CollabPanel({
  embedded, onClose, available, status, url, token, hostJsonPath, error, onStart, onStop, aiActive, grants, onRevoke, grantsRead = true,
  pendingCount = 0, followAi, onFollowAiChange, children,
}: CollabPanelProps) {
  const { t } = useTranslation();
  const connected = status === "connected";
  const locked = collabEditLocked({ status, aiActive: !!aiActive });
  const decidable = collabSetupDecidable({ available, locked, grantsRead });
  // Not decided until the allowed clients are read (no connect step flashing at launch; #689 review a).
  const everConnected = decidable ? collabEverConnected({ locked, grants }) : null;
  const [setupOpen, setSetupOpen] = useState(false); // connected: opened from 「…」, for this opening only
  const [tried, setTried] = useState(loadConnectTried);
  const markTried = () => {
    setTried(true);
    saveConnectTried();
  };
  const showSetup = everConnected === false || (everConnected === true && setupOpen);
  const view = collabStatusView(status, locked);
  const statusLabel = t(`collabPanel.${view.key}`);
  const clients = [...new Set((grants ?? []).map((g) => g.name))].join(t("collabPanel.clientSeparator"));
  const parts = [
    statusLabel,
    connected && clients ? t("collabPanel.allowedClients", { names: clients }) : null,
    pendingCount > 0 ? t("collabPanel.pendingCount", { count: pendingCount }) : null,
  ].filter((p): p is string => !!p);

  return (
    <div className={embedded ? "text-sm" : "fixed bottom-2 right-2 z-50 w-[420px] max-w-[calc(100vw-1rem)] bg-canvas border border-edge rounded-lg shadow-2xl text-sm"}>
      {!embedded && (
        <div className="flex items-center justify-between px-3 py-2 border-b border-edge">
          <span className="text-fg font-medium">🔗 {t("collabPanel.headerTitle")}</span>
          <button onClick={onClose} className="text-muted hover:text-fg px-1" title={t("collabPanel.close")}>
            ✕
          </button>
        </div>
      )}

      <div className="p-3 space-y-3">
        {!available ? (
          <p className="text-muted text-xs leading-relaxed">
            {t("collabPanel.unavailableBefore")}<span className="font-mono">npm run tauri dev</span>{t("collabPanel.unavailableAfter")}
          </p>
        ) : (
          <div data-testid="collab-status" className="flex items-center gap-2">
            <span role="img" aria-label={statusLabel} className={`shrink-0 w-2 h-2 rounded-full ${view.dot}`} />
            <span className="flex-1 min-w-0 text-xs text-fg2 leading-relaxed">{parts.join(t("collabPanel.statusSeparator"))}</span>
            {view.action === "start" && (
              <button onClick={onStart} className={`shrink-0 px-3 py-1 rounded text-xs font-medium ${everConnected ? "bg-accent hover:bg-accent-hi text-on-accent" : "border border-edge hover:bg-surface text-fg"}`}>
                {t("collabPanel.startButton")}
              </button>
            )}
            {(everConnected || (tried && view.action === "stop")) && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  data-testid="collab-more" aria-label={t("collabPanel.moreLabel")} title={t("collabPanel.moreLabel")}
                  className="shrink-0 px-2 py-0.5 rounded text-muted hover:text-fg hover:bg-surface leading-none"
                >
                  …
                </DropdownMenuTrigger>
                <BarMenuContent align="end" className="w-auto min-w-[160px]">
                  {everConnected && (
                    <BarMenuItem onClick={() => setSetupOpen((v) => !v)}>{setupOpen ? t("collabPanel.setupClose") : t("collabPanel.setupSummary")}</BarMenuItem>
                  )}
                  {view.action === "stop" && <BarMenuItem onClick={onStop}>{t("collabPanel.stopButton")}</BarMenuItem>}
                </BarMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}

        {available && error && (
          <div role="alert" className="text-[11px] text-rose-300 bg-rose-950/40 border border-rose-800/50 rounded px-2 py-1.5 break-words">
            {error}
          </div>
        )}

        {showSetup && (
          <CollabSetup
            showHelp={tried || everConnected === true} onTried={markTried} connected={available && connected} locked={locked}
            url={url} token={token} hostJsonPath={hostJsonPath} grants={grants} onRevoke={onRevoke}
            followAi={followAi} onFollowAiChange={onFollowAiChange}
          />
        )}
        {everConnected !== false && setupOpen ? null : children}
      </div>
    </div>
  );
}
