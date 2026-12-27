/**
 * CollabPanel.tsx — つないだ後の ✨ AI の列（AiHub）の上段: 状態 1 行（協働中 / AI 待ち / 停止中 …・許可したアプリ・承認待ち N 件）と
 * 「…」（許可したアプリ・接続の設定・停止）。止まっているときは「再開」を出す（次に要る操作なので）。接続の設定はつなぐ窓（ConnectDrawer）で開く（#978）。
 * What is locked while collaborating, and why, is said ONCE in the notice slot (NoticeSlot, #689) — not here.
 * 「協働中か」 comes from collabEditLocked only (collab-lock.ts, R8).
 */
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CollabStatus } from "../ipc/collab-projection";
import type { GrantView } from "../mcp/host-approval";
import { collabEditLocked } from "./collab-lock";
import { collabStatusView } from "./collab-panel-view";
import { GrantRows, type GrantedDocuments } from "./CollabSetup";
import { BarMenuContent, BarMenuItem } from "./BarMenu";
import { DropdownMenu, DropdownMenuTrigger } from "./ui/dropdown-menu";

interface CollabPanelProps {
  status: CollabStatus;
  error?: string;
  onStart: () => void;
  onStop: () => void;
  onOpenSetup: () => void;
  onClose: () => void;
  /** #727 (ADR-0040 D1): an allowed AI has started calling (= collaborating, edit-locked). The host itself runs
   *  from app launch, so `connected` without this means "waiting for an AI". */
  aiActive?: boolean;
  /** #727 (D3-5): the clients the human allowed (shown by name; revoked from 「…」 → 許可したアプリ, #988). */
  grants?: GrantView[];
  onRevoke?: (key: string) => void;
  /** The documents each app may use (ADR-0047 D2) — listed under it, each with its own 取り消し. */
  documents?: GrantedDocuments;
  /** #689: AI clients waiting for [許可] (the decision is the approval dialog) — shown in the status line. */
  pendingCount?: number;
  /** The asks / the AI's changes. */
  children?: ReactNode;
}

export default function CollabPanel({ status, error, onStart, onStop, onOpenSetup, onClose, aiActive, grants, onRevoke, documents, pendingCount = 0, children }: CollabPanelProps) {
  const { t } = useTranslation();
  const connected = status === "connected";
  const [grantsOpen, setGrantsOpen] = useState(false);
  const view = collabStatusView(status, collabEditLocked({ status, aiActive: !!aiActive }));
  const statusLabel = t(`collabPanel.${view.key}`);
  const clients = [...new Set((grants ?? []).map((g) => g.name))].join(t("collabPanel.clientSeparator"));
  const parts = [
    statusLabel,
    connected && clients ? t("collabPanel.allowedClients", { names: clients }) : null,
    pendingCount > 0 ? t("collabPanel.pendingCount", { count: pendingCount }) : null,
  ].filter((p): p is string => !!p);

  return (
    <div className="space-y-4 text-sm">
      <div data-testid="collab-status" className="flex items-center gap-2">
        <span role="img" aria-label={statusLabel} className={`shrink-0 w-2 h-2 rounded-full ${view.dot}`} />
        <span className="flex-1 min-w-0 text-xs text-fg2 leading-relaxed">{parts.join(t("collabPanel.statusSeparator"))}</span>
        {view.action === "start" && (
          <button onClick={onStart} className="shrink-0 px-3 py-1 rounded text-xs font-medium bg-accent hover:bg-accent-hi text-on-accent">
            {t("collabPanel.startButton")}
          </button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            data-testid="collab-more" aria-label={t("collabPanel.moreLabel")} title={t("collabPanel.moreLabel")}
            className="shrink-0 px-2 py-0.5 rounded text-muted hover:text-fg hover:bg-surface leading-none"
          >
            …
          </DropdownMenuTrigger>
          <BarMenuContent align="end" className="w-auto min-w-[160px]">
            {/* Only while the host runs: 取り消し goes through it. */}
            {connected && grants && onRevoke && <BarMenuItem onClick={() => setGrantsOpen(true)}>{t("collabPanel.grantsMenu")}</BarMenuItem>}
            <BarMenuItem onClick={onOpenSetup}>{t("collabPanel.setupSummary")}</BarMenuItem>
            {view.action === "stop" && <BarMenuItem onClick={onStop}>{t("collabPanel.stopButton")}</BarMenuItem>}
          </BarMenuContent>
        </DropdownMenu>
        <button onClick={onClose} className="shrink-0 text-muted hover:text-fg text-lg leading-none" title={t("aiPanel.close")} aria-label={t("aiPanel.close")}>×</button>
      </div>

      {grantsOpen && connected && grants && onRevoke && (
        <section data-testid="collab-grants" aria-label={t("collabPanel.grantsMenu")} className="space-y-2 rounded-lg bg-field px-3 py-2">
          <div className="flex items-center">
            <h3 className="text-xs font-medium text-fg">{t("collabPanel.grantsMenu")}</h3>
            <button onClick={() => setGrantsOpen(false)} className="ml-auto text-[11px] text-accent-soft hover:text-fg">{t("collabPanel.grantsClose")}</button>
          </div>
          <GrantRows grants={grants} onRevoke={onRevoke} documents={documents} />
          <p className="text-[11px] text-muted leading-relaxed">{t("collabPanel.revokeNote")}</p>
        </section>
      )}
      {error && (
        <div role="alert" className="text-[11px] text-rose-300 bg-rose-950/40 border border-rose-800/50 rounded px-2 py-1.5 break-words">
          {error}
        </div>
      )}
      {children}
    </div>
  );
}
