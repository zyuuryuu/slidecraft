/**
 * ConnectTargetPicker.tsx — #823: 「外部の AI から使う」の既定の画面。見える操作は「接続先を選ぶ（4 つ）＋主ボタン 1 つ＋
 * 接続を確認」だけ。ADR-0042 D2 の ✨ AI パネル「未接続の顔」でもこの部品をそのまま使う（重複を作らない）。
 *
 * 主ボタン（接続先ごと）:
 *  - Claude: 中で Claude Code（`claude mcp add` を確認のうえ実行・無ければコピー）と Claude Desktop（.mcpb）を出し分け。
 *    既定は defaultClaudeApp（claude が見つかるか・OS）。
 *  - GitHub Copilot（CLI）: `copilot mcp add …` をコピー。
 *  - VS Code + Copilot: ~/.copilot/mcp-config.json の断片をコピー（Copilot CLI と同じファイル）。
 *  - Cursor（Grok Build）: Cursor の install link を開く（Cursor 側が確認して登録）。開けなければ mcp.json をコピー。
 * 手で登録するための生の文字列（コマンド・JSON）は CollabRegistration の「詳細」に畳む。
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { openAppLink } from "../ipc/app-link";
import { buildRegistrationSnippets } from "./collab-panel-snippets";
import ClaudeCodeRegister, { primaryBtn } from "./ClaudeCodeRegister";
import { McpbDownload, McpDoctor } from "./CollabDiagnostics";
import {
  CONNECT_TARGETS, copilotCliCommand, copilotConfigJson, cursorInstallLink, defaultClaudeApp, loadConnectTarget, saveConnectTarget,
  type ClaudeApp, type ConnectTarget,
} from "./connect-targets";
import { useMcpInstall, useRegisterPlan } from "./use-mcp-install";

const seg = (on: boolean) =>
  `px-2 py-1 rounded text-xs leading-tight transition-colors ${on ? "bg-accent text-on-accent" : "text-muted hover:text-fg hover:bg-surface"}`;

/** Copy `value`, then say so (or that the clipboard was blocked) — never silent. */
function CopyMain({ label, value, hint }: { label: string; value: string; hint: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <div className="space-y-1">
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setState("copied");
          } catch {
            setState("failed");
          }
        }}
        className={primaryBtn}
      >
        {label}
      </button>
      <p className="text-[10px] text-dim leading-relaxed">{hint}</p>
      {state === "copied" && <p role="status" className="text-[10px] text-emerald-300/80 leading-relaxed">{t("connectTargets.copiedNotice")}</p>}
      {state === "failed" && <p role="alert" className="text-[10px] text-amber-300/80 leading-relaxed">{t("collabPanel.copyFailedNotice")}</p>}
    </div>
  );
}

function CursorMain({ link, fallback }: { link: string; fallback: string }) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  return (
    <div className="space-y-1">
      <button onClick={async () => setFailed(!(await openAppLink(link)))} className={primaryBtn}>
        {t("connectTargets.cursorOpen")}
      </button>
      <p className="text-[10px] text-dim leading-relaxed">{t("connectTargets.cursorHint")}</p>
      {failed && <CopyMain label={t("connectTargets.cursorCopy")} value={fallback} hint={t("connectTargets.cursorOpenFailed")} />}
    </div>
  );
}

export default function ConnectTargetPicker() {
  const { t } = useTranslation();
  const lookup = useMcpInstall();
  const info = lookup?.kind === "resolved" ? lookup.info : null;
  const os = info?.os ?? null;
  const snippets = buildRegistrationSnippets(info);
  const plan = useRegisterPlan();
  const [target, setTarget] = useState<ConnectTarget>(loadConnectTarget);
  // null = follow the default (it can change once the `claude` lookup resolves); a click pins the choice.
  const [claudePick, setClaudePick] = useState<ClaudeApp | null>(null);
  const claudeApp = claudePick ?? defaultClaudeApp(os, plan?.kind === "ready");
  const choose = (v: ConnectTarget) => {
    setTarget(v);
    saveConnectTarget(v);
  };

  return (
    <div data-testid="connect-targets" className="space-y-2">
      <p className="text-xs text-fg2">{t("connectTargets.question")}</p>
      <div role="group" aria-label={t("connectTargets.groupLabel")} className="grid grid-cols-2 gap-1 rounded-md border border-edge bg-field p-0.5">
        {CONNECT_TARGETS.map((v) => (
          <button key={v} type="button" aria-pressed={target === v} onClick={() => choose(v)} className={seg(target === v)}>
            {t(`connectTargets.target.${v}`)}
          </button>
        ))}
      </div>

      {target === "claude" && (
        <>
          <div role="group" aria-label={t("connectTargets.claudeAppLabel")} className="flex items-center gap-1">
            {(["code", "desktop"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={claudeApp === v} onClick={() => setClaudePick(v)} className={seg(claudeApp === v)}>
                {t(`connectTargets.claudeApp.${v}`)}
              </button>
            ))}
          </div>
          {claudeApp === "code"
            ? <ClaudeCodeRegister command={snippets.claudeCode} os={os ?? "linux"} mountPlan={plan} />
            : <McpbDownload os={os} />}
        </>
      )}
      {target === "copilot" && (
        <CopyMain label={t("connectTargets.copyCommand")} value={copilotCliCommand(info)} hint={t("connectTargets.copilotHint")} />
      )}
      {target === "vscode" && (
        <CopyMain label={t("connectTargets.copyConfig")} value={copilotConfigJson(info)} hint={t("connectTargets.vscodeHint")} />
      )}
      {target === "cursor" && <CursorMain link={cursorInstallLink(info)} fallback={snippets.mcpJson} />}

      <McpDoctor />
    </div>
  );
}
