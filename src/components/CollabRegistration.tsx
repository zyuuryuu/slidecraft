/**
 * CollabRegistration.tsx — #823: 手で登録するための生の文字列（「詳細」の中）。既定の画面は ConnectTargetPicker
 * （接続先を選ぶ＋主ボタン＋接続を確認）。ここには、主ボタンを使えないときに自分で貼る文字列を、この install の実際の
 * 値（Rust `mcp_install_info`・#520）から作って並べる: Claude Code の 1 行・Claude Desktop の項目・GitHub Copilot
 * （VS Code・CLI 共通の ~/.copilot/mcp-config.json）・Cursor など（mcp.json 全体）。ブラウザ版や IPC 失敗では起動語の形を出し、
 * そう言う。
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { buildRegistrationSnippets } from "./collab-panel-snippets";
import { copilotConfigJson } from "./connect-targets";
import { useMcpInstall } from "./use-mcp-install";

export function CopyButton({ value }: { value: string }) {
  const { t } = useTranslation();
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        } catch {
          /* clipboard blocked — the field is selectable as a fallback */
        }
      }}
      className="px-2 py-1 text-[11px] rounded bg-edge hover:bg-accent/50 text-fg shrink-0"
    >
      {done ? t("collabPanel.copied") : t("collabPanel.copy")}
    </button>
  );
}

export function Field({ label, value, mono = true }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[10px] text-faint mb-0.5">{label}</div>
      <div className="flex items-center gap-1.5">
        <input
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          className={`flex-1 min-w-0 px-2 py-1 rounded bg-void border border-edge text-fg2 text-[11px] ${mono ? "font-mono" : ""}`}
        />
        <CopyButton value={value} />
      </div>
    </div>
  );
}

function JsonField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] text-faint mb-0.5">{label}</div>
      <div className="flex items-start gap-1.5">
        <textarea
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          rows={value.split("\n").length}
          className="flex-1 min-w-0 px-2 py-1 rounded bg-void border border-edge text-fg2 text-[11px] font-mono resize-none"
        />
        <CopyButton value={value} />
      </div>
    </div>
  );
}

export default function CollabRegistration() {
  const { t } = useTranslation();
  const lookup = useMcpInstall();
  const info = lookup?.kind === "resolved" ? lookup.info : null;
  const snippets = buildRegistrationSnippets(info);

  const sourceHint =
    lookup === null ? null
    : lookup.kind === "browser" ? t("collabPanel.pathsBrowserHint")
    : lookup.kind === "error" ? t("collabPanel.pathsErrorHint", { error: lookup.error })
    : lookup.info.launcherOnPath ? t("collabPanel.pathsLauncherHint", { os: lookup.info.os })
    : t("collabPanel.pathsRealHint", { os: lookup.info.os });

  return (
    <div className="space-y-2" data-testid="manual-registration">
      <Field label={t("collabPanel.addToClaudeCode")} value={snippets.claudeCode} />
      <Field label={t("collabPanel.desktopClientsLabel")} value={snippets.desktopJson} />
      <JsonField label={t("connectTargets.copilotJsonLabel")} value={copilotConfigJson(info)} />
      <JsonField label={t("collabPanel.mcpJsonLabel")} value={snippets.mcpJson} />
      {sourceHint && <p className="text-[10px] text-dim leading-relaxed break-words">{sourceHint}</p>}
      <p className="text-[10px] text-faint leading-relaxed">{t("collabPanel.otherClientsHint")}</p>
    </div>
  );
}
