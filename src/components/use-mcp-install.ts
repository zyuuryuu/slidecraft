/**
 * use-mcp-install.ts — one-shot reads shared by the registration UI (#520/#530, #823): this install's facts
 * (Rust `mcp_install_info`) and the read-only `claude mcp add` plan. `null` = still resolving.
 */
import { useEffect, useState } from "react";
import { lookupMcpInstall, type McpInstallLookup } from "../ipc/mcp-install";
import { planClaudeRegister, type RegisterPlanLookup } from "../ipc/claude-register";

function useOnce<T>(read: () => Promise<T>): T | null {
  const [v, setV] = useState<T | null>(null);
  useEffect(() => {
    let alive = true;
    void read().then((r) => { if (alive) setV(r); });
    return () => { alive = false; };
  }, [read]);
  return v;
}

export function useMcpInstall(): McpInstallLookup | null {
  return useOnce(lookupMcpInstall);
}

/** Read-only plan lookup at mount — only to label the button and pick the Claude default (a click re-plans). */
export function useRegisterPlan(): RegisterPlanLookup | null {
  return useOnce(planClaudeRegister);
}
