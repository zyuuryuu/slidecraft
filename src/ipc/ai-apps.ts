/**
 * ai-apps.ts — IPC for #979 (Rust: ai_app_register.rs): which AI apps are on this PC, what 「つなぐ」 would run or write
 * for each, and doing it. The webview passes only WHICH app — commands, paths and entries are built in Rust.
 * Dual-mode like mcp-install.ts: a plain browser reports `browser`; an IPC failure is returned with its reason.
 */
import { runningInTauri } from "./commands";

export type AiApp = "claudeCode" | "claudeDesktop" | "copilot" | "vscode" | "cursor";

/** Mirrors Rust `Action` (serde tag `kind`). */
export type AiAppAction =
  | { kind: "command"; program: string; steps: string[][]; writes: string }
  | { kind: "file"; path: string; entry: unknown }
  | { kind: "manual"; reason: "notFound" | "unreadable"; path: string; detail: string };

/** Mirrors Rust `AppPlan`. */
export interface AiAppPlan {
  app: AiApp;
  found: boolean;
  registered: "no" | "same" | "different";
  action: AiAppAction;
  /** The app reads its MCP config only at launch. */
  restart: boolean;
  /** Claude Code only: no `claude` command on this PC, just the one inside Claude Desktop (#1005). */
  bundled: boolean;
  /** The entry found is the `slidecraft` one a version before the rename wrote (ADR-0055). */
  legacy?: boolean;
}

/** Mirrors Rust `Outcome` (serde tag `kind`). */
export type RegisterOutcome =
  | { kind: "ran"; program: string; args: string[]; exitCode: number | null; stdout: string; stderr: string; timedOut: boolean }
  | { kind: "spawnFailed"; program: string; args: string[]; error: string }
  | { kind: "written"; path: string; backup: string | null }
  | { kind: "writeFailed"; path: string; error: string }
  | { kind: "manual"; reason: "notFound" | "unreadable"; path: string; detail: string };

export type AiAppsLookup = { kind: "resolved"; plans: AiAppPlan[] } | { kind: "browser" } | { kind: "error"; error: string };
export type RegisterResult = RegisterOutcome | { kind: "error"; error: string };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function lookupAiApps(): Promise<AiAppsLookup> {
  if (!runningInTauri()) return { kind: "browser" };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return { kind: "resolved", plans: await invoke<AiAppPlan[]>("ai_app_plans") };
  } catch (e) {
    return { kind: "error", error: message(e) };
  }
}

/** Call only after the user saw the plan and pressed つなぐ. */
export async function registerAiApp(target: AiApp): Promise<RegisterResult> {
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<RegisterOutcome>("register_ai_app", { target });
  } catch (e) {
    return { kind: "error", error: message(e) };
  }
}
