/**
 * use-mcp-install.ts — one-shot reads shared by the registration UI (#520, #823, #979): this install's facts
 * (Rust `mcp_install_info`) and the AI apps on this PC (`ai_app_plans`). `null` = still resolving.
 */
import { useEffect, useState } from "react";
import { lookupMcpInstall, type McpInstallLookup } from "../ipc/mcp-install";
import { lookupAiApps, type AiAppsLookup } from "../ipc/ai-apps";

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

/** Which AI apps are here and what つなぐ would do (read at each opening of the connect drawer). */
export function useAiApps(): AiAppsLookup | null {
  return useOnce(lookupAiApps);
}
