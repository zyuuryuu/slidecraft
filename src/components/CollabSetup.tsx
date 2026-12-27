/**
 * CollabSetup.tsx — つなぐ窓（ConnectDrawer）の「つながらないとき」: 接続を確認・停止と再開・「詳細」（手で貼る文字列・
 * HTTP 直結・許可したクライアントの一覧）。つなぐを押した後か、つないだ後に「…」→ 接続の設定 から開いたときに出せる。
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { GrantView } from "../mcp/host-approval";
import type { PermissionView } from "../mcp/host-sharing";
import { maskToken, httpSnippet } from "./collab-panel-snippets";
import CollabRegistration, { CopyButton, Field } from "./CollabRegistration";
import { McpbDownload, McpDoctor } from "./CollabDiagnostics";
import { useMcpInstall } from "./use-mcp-install";

/**
 * The HTTP-direct registration path — folded away by default (ADR-0033 / #283: registering the collab
 * host's URL+token directly is an anti-pattern, since the port is ephemeral and the token rotates every
 * GUI launch). Kept as a fallback for clients that can't spawn a stdio process. The token stays masked
 * even once this block is opened; only the explicit reveal toggle shows it.
 */
export function AdvancedHttp({
  open, onToggle, url, token, hostJsonPath,
}: { open: boolean; onToggle: () => void; url?: string; token?: string; hostJsonPath?: string }) {
  const { t } = useTranslation();
  const [revealed, setRevealed] = useState(false);
  const snippetFull = url && token ? httpSnippet(url, token) : "";
  const snippetDisplay = url && token ? httpSnippet(url, revealed ? token : maskToken(token)) : "";

  return (
    <div className="pt-1 border-t border-edge/60">
      <button
        onClick={onToggle}
        className="w-full flex items-center gap-1 text-[11px] text-accent-soft hover:text-fg py-1"
      >
        <span>{open ? "▾" : "▸"}</span>
        <span>{t("collabPanel.advancedHttpSummary")}</span>
      </button>
      {open && (
        <div className="space-y-2 pl-3 border-l border-edge">
          <p className="text-[10px] text-amber-300/80 leading-relaxed">{t("collabPanel.httpAntipatternNotice")}</p>

          {url && <Field label={t("collabPanel.endpointLabel")} value={url} />}

          {token && (
            <div>
              <div className="text-[10px] text-faint mb-0.5 flex items-center justify-between">
                <span>{t("collabPanel.tokenLabel")}</span>
                <button onClick={() => setRevealed((v) => !v)} className="text-accent-soft hover:text-fg text-[10px]">
                  {revealed ? t("collabPanel.hideToken") : t("collabPanel.revealToken")}
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  readOnly
                  value={revealed ? token : maskToken(token)}
                  onFocus={(e) => { if (revealed) e.currentTarget.select(); }}
                  className="flex-1 min-w-0 px-2 py-1 rounded bg-void border border-edge text-fg2 text-[11px] font-mono"
                />
                <CopyButton value={token} />
              </div>
            </div>
          )}

          {snippetDisplay && (
            <div>
              <div className="text-[10px] text-faint mb-0.5">{t("collabPanel.httpSnippetLabel")}</div>
              <div className="flex items-start gap-1.5">
                <textarea
                  readOnly
                  value={snippetDisplay}
                  onFocus={(e) => { if (revealed) e.currentTarget.select(); }}
                  rows={3}
                  className="flex-1 min-w-0 px-2 py-1 rounded bg-void border border-edge text-fg2 text-[11px] font-mono resize-none"
                />
                <CopyButton value={snippetFull} />
              </div>
            </div>
          )}

          {hostJsonPath && (
            <div className="text-[10px] text-dim break-all">{t("collabPanel.handshakeLabel", { path: hostJsonPath })}</div>
          )}
        </div>
      )}
    </div>
  );
}

/** #727 (D3-5): the allowed clients as ONE folded line ("許可したクライアント（N）"); opened, one row per client
 *  with its own 取り消し (= that pair's secret is void; the shared token is not rotated). */
export function ClientGrantList({ open, onToggle, grants, onRevoke }: { open: boolean; onToggle: () => void; grants: GrantView[]; onRevoke: (key: string) => void }) {
  const { t } = useTranslation();
  return (
    <div>
      <button onClick={onToggle} className="w-full flex items-center gap-1 text-[11px] text-accent-soft hover:text-fg py-1">
        <span>{open ? "▾" : "▸"}</span>
        <span>{t("collabPanel.grantsSummary", { count: grants.length })}</span>
      </button>
      {open && <div className="pl-3 border-l border-edge"><GrantRows grants={grants} onRevoke={onRevoke} /></div>}
    </div>
  );
}

/** What the allowed apps may use: one permission = one conversation's right to one document. */
export interface GrantedDocuments {
  permissions: readonly PermissionView[];
  titleOf: (docId: string) => string;
  onRevoke: (permissionId: string) => void;
}

/** One row per allowed client, and under it the documents it may use (ADR-0047 D2). Also opened straight from 「…」 in the ✨ AI column (CollabPanel, #988). */
export function GrantRows({ grants, onRevoke, documents }: { grants: GrantView[]; onRevoke: (key: string) => void; documents?: GrantedDocuments }) {
  const { t, i18n } = useTranslation();
  const time = (ms: number) => new Date(ms).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" });
  return (
    <ul className="space-y-1">
      {grants.length === 0 && <li className="text-[11px] text-dim">{t("collabPanel.grantsEmpty")}</li>}
      {grants.map((g) => (
        <li key={g.key} className="text-[11px] text-fg2">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate">
              {g.name} <span className="text-dim">{g.version}</span> <span className="font-mono text-dim">{g.fingerprint}</span>
              {g.kind === "session" && <span className="text-dim"> · {t("collabPanel.grantSessionOnly")}</span>}
            </span>
            <button onClick={() => onRevoke(g.key)} className="shrink-0 text-rose-300 hover:text-rose-200">{t("collabPanel.revoke")}</button>
          </div>
          {documents?.permissions.filter((p) => p.app === g.key).map((p) => {
            const title = documents.titleOf(p.docId);
            return (
              <div key={p.id} data-testid="document-permission" className="pl-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate" title={t("collabPanel.documentLastUsed", { title, time: time(p.lastUsedAt) })}>
                    {t("collabPanel.documentPermission", { title })}
                    {p.label !== p.name && <span className="text-dim">{p.label.slice(p.name.length)}</span>}
                  </span>
                  <button onClick={() => documents.onRevoke(p.id)} aria-label={t("collabPanel.revokeDocument", { title })} className="shrink-0 text-rose-300 hover:text-rose-200">{t("collabPanel.revoke")}</button>
                </div>
                {p.twoUsers && <p title={t("collabPanel.twoUsersHint")} className="pl-3 text-warn">{t("collabPanel.twoUsers")}</p>}
              </div>
            );
          })}
        </li>
      ))}
    </ul>
  );
}

export interface CollabSetupProps {
  /** The host runs (the HTTP-direct fallback has a URL/token only then). */
  connected: boolean;
  /** 協働中 (edit-locked) — the co-edit explanation applies only then. */
  locked: boolean;
  /** Claude Desktop is the chosen app → its .mcpb is the other way in. */
  showMcpb: boolean;
  url?: string;
  token?: string;
  hostJsonPath?: string;
  grants?: GrantView[];
  onRevoke?: (key: string) => void;
  onStop: () => void;
}

export default function CollabSetup({ connected, locked, showMcpb, url, token, hostJsonPath, grants, onRevoke, onStop }: CollabSetupProps) {
  const { t } = useTranslation();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [grantsOpen, setGrantsOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const install = useMcpInstall();

  return (
    <div data-testid="collab-setup" className="space-y-2">
      <McpDoctor />
      {showMcpb && <McpbDownload os={install?.kind === "resolved" ? install.info.os : null} />}
      <button
        data-testid="collab-details-toggle"
        onClick={() => setDetailsOpen((v) => !v)}
        aria-expanded={detailsOpen}
        className="w-full flex items-center gap-1 text-[11px] text-accent-soft hover:text-fg py-1"
      >
        <span>{detailsOpen ? "▾" : "▸"}</span>
        <span>{t("connectTargets.detailsSummary")}</span>
      </button>
      {detailsOpen && (
        <div className="space-y-2 pl-3 border-l border-edge">
          <CollabRegistration />
          {connected && (
            <AdvancedHttp open={advancedOpen} onToggle={() => setAdvancedOpen((v) => !v)} url={url} token={token} hostJsonPath={hostJsonPath} />
          )}
          {/* Only while the host runs: 取り消し goes through it (after 停止 the last known grants are kept for the
              connected / not-connected decision, but a revoke there would do nothing). */}
          {connected && grants && onRevoke && <ClientGrantList open={grantsOpen} onToggle={() => setGrantsOpen((v) => !v)} grants={grants} onRevoke={onRevoke} />}
        </div>
      )}
      {connected && (
        <button onClick={onStop} className="text-[11px] text-accent-soft hover:text-fg py-1">{t("connectTargets.stopHost")}</button>
      )}
      {locked && <p className="text-[10px] text-emerald-300/80 leading-relaxed">{t("collabPanel.coEditNotice")}</p>}
    </div>
  );
}
