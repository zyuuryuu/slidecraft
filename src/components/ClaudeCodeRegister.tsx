/**
 * ClaudeCodeRegister.tsx — the one-click "Claude Code に登録" (#530), moved out of CollabRegistration for #823 so the
 * connect-target picker can show it as Claude Code's main button. On desktop with `claude` found it shows the EXACT
 * command (built in Rust — the webview passes no strings) in a confirm dialog and runs it only on OK; otherwise —
 * browser build, `claude` missing, spawn/IPC error, or a failed run — it copies `command` and says why.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { InstallOs } from "../ipc/mcp-install";
import { planClaudeRegister, runClaudeRegister, type RegisterPlanLookup } from "../ipc/claude-register";
import { outcomeView, planAction, type OutcomeView } from "./claude-register-view";
import { RegisterConfirm, RegisterResult } from "./ClaudeRegisterFlow";

type Flow =
  | { step: "idle" }
  | { step: "confirm"; command: string; busy: boolean }
  | { step: "done"; view: OutcomeView; copy: "copied" | "failed" | null };

export const primaryBtn = "w-full py-2 rounded-md bg-accent hover:bg-accent-hi disabled:opacity-60 text-on-accent text-sm font-medium";

export default function ClaudeCodeRegister({ command, os, mountPlan, label, onPress }: {
  command: string; os: InstallOs; mountPlan: RegisterPlanLookup | null; label: string;
  /** The button was pressed (#952: only then the picker shows 接続を確認 and 詳細). */
  onPress?: () => void;
}) {
  const { t } = useTranslation();
  const [flow, setFlow] = useState<Flow>({ step: "idle" });

  /** The #520 path: copy the command. Reports a blocked clipboard. */
  const finish = async (view: OutcomeView) => {
    let copy: "copied" | "failed" | null = null;
    if (view.copyFallback) {
      try {
        await navigator.clipboard.writeText(command);
        copy = "copied";
      } catch {
        copy = "failed";
      }
    }
    setFlow({ step: "done", view, copy });
  };

  /** Click: re-plan (fresh `claude` lookup) → confirm dialog, or straight to the copy fallback with the reason. */
  const start = async () => {
    onPress?.();
    const action = planAction(await planClaudeRegister(), os);
    if (action.kind === "confirm") setFlow({ step: "confirm", command: action.command, busy: false });
    else await finish(action.view);
  };

  /** Confirm OK: the only path that executes anything. */
  const run = async () => {
    if (flow.step !== "confirm") return;
    setFlow({ ...flow, busy: true });
    await finish(outcomeView(await runClaudeRegister()));
  };

  return (
    <div className="space-y-1.5">
      {flow.step === "confirm" ? (
        <RegisterConfirm command={flow.command} busy={flow.busy} onCancel={() => setFlow({ step: "idle" })} onRun={run} />
      ) : (
        <>
          <button onClick={start} className={primaryBtn}>{label}</button>
          {flow.step === "idle" && <p className="text-[11px] text-muted leading-relaxed">
            {mountPlan?.kind === "ready" ? t("connectTargets.claudeCodeRunHint") : t("connectTargets.claudeCodeCopyHint")}
          </p>}
        </>
      )}
      {flow.step === "done" && <RegisterResult view={flow.view} copy={flow.copy} />}
    </div>
  );
}
