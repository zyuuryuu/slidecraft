/**
 * ConnectTargetPicker.tsx — #823／#952: AI アプリとつなぐ画面。見える操作は「接続先を選ぶ（4 つ）→ つなぐ」の 1 手だけ。
 * 塗りのボタンは主ボタン 1 つで、選択中の接続先は枠線と ✓ で示す。押した後の「接続を確認」「詳細」は CollabSetup が出す。
 *
 * 主ボタン（接続先ごと。押すと何が起きるかを下の 1 行に書く）:
 *  - Claude: Claude Code（`claude mcp add` を確認のうえ実行・無ければコピー）か Claude Desktop（.mcpb）。どちらかは
 *    defaultClaudeApp（claude が見つかるか・OS）で決めてボタンに名前を出し、押した後にもう片方への切り替えを出す。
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
import { McpbDownload } from "./CollabDiagnostics";
import {
  CONNECT_TARGETS, copilotCliCommand, copilotConfigJson, cursorInstallLink, defaultClaudeApp, loadConnectTarget, saveConnectTarget,
  type ClaudeApp, type ConnectTarget,
} from "./connect-targets";
import { useMcpInstall, useRegisterPlan } from "./use-mcp-install";

const card = (on: boolean) =>
  `flex items-center justify-between gap-2 px-3 py-2 rounded-md border text-left text-sm leading-tight transition-colors ${
    on ? "border-accent bg-accent/10 text-fg" : "border-muted/30 bg-canvas text-fg2 hover:text-fg hover:bg-surface"
  }`;

/** Copy `value`, then say so (or that the clipboard was blocked) — never silent. */
function CopyMain({ label, value, hint, next, onPress }: { label: string; value: string; hint: string; next?: string; onPress?: () => void }) {
  const { t } = useTranslation();
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <div className="space-y-1.5">
      <button
        onClick={async () => {
          onPress?.();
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
      {state === "idle" && <p className="text-[11px] text-muted leading-relaxed">{hint}</p>}
      {state === "copied" && <p role="status" className="text-[10px] text-emerald-300/80 leading-relaxed">{t("connectTargets.copiedNotice")} {next}</p>}
      {state === "failed" && <p role="alert" className="text-[10px] text-amber-300/80 leading-relaxed">{t("collabPanel.copyFailedNotice")}</p>}
    </div>
  );
}

function CursorMain({ label, link, fallback, onPress }: { label: string; link: string; fallback: string; onPress?: () => void }) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  return (
    <div className="space-y-1.5">
      <button
        onClick={async () => {
          onPress?.();
          setFailed(!(await openAppLink(link)));
        }}
        className={primaryBtn}
      >
        {label}
      </button>
      <p className="text-[11px] text-muted leading-relaxed">{t("connectTargets.cursorHint")}</p>
      {failed && <CopyMain label={t("connectTargets.cursorCopy")} value={fallback} hint={t("connectTargets.cursorOpenFailed")} />}
    </div>
  );
}

export default function ConnectTargetPicker({ tried = false, onTried }: {
  /** 「つなぐ」を押したことがある → Claude の中の切り替え（Code ⇄ Desktop）も出す。 */
  tried?: boolean;
  onTried?: () => void;
}) {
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

  const connectLabel = t("connectTargets.connect", { app: t(target === "claude" ? `connectTargets.claudeApp.${claudeApp}` : `connectTargets.target.${target}`) });
  const otherClaude: ClaudeApp = claudeApp === "code" ? "desktop" : "code";
  // Claude Desktop には Linux 版が無い。
  const canSwitchClaude = !(otherClaude === "desktop" && os === "linux");

  return (
    <div data-testid="connect-targets" className="space-y-3">
      <p className="text-sm text-fg">{t("connectTargets.question")}</p>
      <div role="group" aria-label={t("connectTargets.groupLabel")} className="grid grid-cols-2 gap-2">
        {CONNECT_TARGETS.map((v) => (
          <button key={v} type="button" aria-pressed={target === v} onClick={() => choose(v)} className={card(target === v)}>
            <span>{t(`connectTargets.target.${v}`)}</span>
            {target === v && <span aria-hidden="true" className="text-accent-soft">✓</span>}
          </button>
        ))}
      </div>

      {target === "claude" && (
        <div className="space-y-1.5">
          {claudeApp === "code"
            ? <ClaudeCodeRegister command={snippets.claudeCode} os={os ?? "linux"} mountPlan={plan} label={connectLabel} onPress={onTried} />
            : <McpbDownload os={os} label={connectLabel} onPress={onTried} onStuck={onTried} />}
          {canSwitchClaude && (tried ? (
            <button type="button" onClick={() => setClaudePick(otherClaude)} className="text-[11px] text-accent-soft hover:text-fg underline underline-offset-2">
              {t("connectTargets.switchClaude", { app: t(`connectTargets.claudeApp.${otherClaude}`) })}
            </button>
          ) : (
            <p className="text-[11px] text-muted leading-relaxed">{t("connectTargets.switchClaudeHint", { app: t(`connectTargets.claudeApp.${otherClaude}`) })}</p>
          ))}
        </div>
      )}
      {/* key: a target's own「コピーしました」 must not carry over to the next target. */}
      {target === "copilot" && (
        <CopyMain key="copilot" label={connectLabel} value={copilotCliCommand(info)} hint={t("connectTargets.copilotHint")} next={t("connectTargets.copilotNext")} onPress={onTried} />
      )}
      {target === "vscode" && (
        <CopyMain key="vscode" label={connectLabel} value={copilotConfigJson(info)} hint={t("connectTargets.vscodeHint")} next={t("connectTargets.vscodeNext")} onPress={onTried} />
      )}
      {target === "cursor" && <CursorMain label={connectLabel} link={cursorInstallLink(info)} fallback={snippets.mcpJson} onPress={onTried} />}
    </div>
  );
}
