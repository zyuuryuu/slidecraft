/**
 * connect-view.ts — #978／#979: つなぐ窓（ConnectDrawer）の純粋な判断。DOM/Tauri なし。
 *  - どの接続先を選んだ状態で出すか（見つかった 1 つ／複数なら前に選んだもの）。
 *  - Claude の行が Claude Code と Claude Desktop のどちらを指すか。
 *  - 登録の結果を、成功か、理由つきの失敗（手で貼る方式に切り替える）かに分ける。
 */
import type { AiApp, AiAppPlan, AiAppsLookup, RegisterResult } from "../ipc/ai-apps";
import type { InstallOs } from "../ipc/mcp-install";
import { CONNECT_TARGETS, type ClaudeApp, type ConnectTarget } from "./connect-targets";
import { formatArgv } from "./collab-panel-snippets";

const planOf = (plans: readonly AiAppPlan[], app: AiApp) => plans.find((p) => p.app === app);

/**
 * Claude の行の既定: 登録済み → 見つかった → （どちらも無ければ）Claude Code の順。Code を先に見る。
 * ただし Claude Code がデスクトップアプリの中にしか無い PC では Desktop を先に見る（#1005）: Desktop への登録は
 * アプリのチャットと Code の両方に効き、Claude Code への登録はチャットに効かない。
 */
export function defaultClaudeApp(plans: readonly AiAppPlan[]): ClaudeApp {
  const code = planOf(plans, "claudeCode");
  const desktop = planOf(plans, "claudeDesktop");
  if (desktop?.found && code?.bundled && code.registered !== "same") return "desktop";
  if (desktop?.found && (!code?.found || (desktop.registered === "same" && code.registered !== "same"))) return "desktop";
  return "code";
}

export function appOf(target: ConnectTarget, claude: ClaudeApp): AiApp {
  return target === "claude" ? (claude === "code" ? "claudeCode" : "claudeDesktop") : target;
}

/** 前に選んだものが見つかればそれ、無ければ見つかった最初の 1 つ、何も見つからなければ前に選んだもの。 */
export function defaultTarget(plans: readonly AiAppPlan[], remembered: ConnectTarget): ConnectTarget {
  const claude = defaultClaudeApp(plans);
  const found = CONNECT_TARGETS.filter((t) => planOf(plans, appOf(t, claude))?.found);
  return found.includes(remembered) ? remembered : (found[0] ?? remembered);
}

export function planFor(lookup: AiAppsLookup | null, app: AiApp): AiAppPlan | null {
  return lookup?.kind === "resolved" ? (planOf(lookup.plans, app) ?? null) : null;
}

/** 「AI に共有」で開くアプリ: 前につないだ接続先。Claude は、許可したアプリの名前（MCP の clientInfo.name。Claude Code＝
 *  claude-code・Claude Desktop のチャット＝claude-ai）が片方だけならそちら、分からなければ登録の様子から選ぶ。 */
export function shareApp(lookup: AiAppsLookup | null, target: ConnectTarget, appNames: readonly string[]): { app: AiApp; bundled: boolean } {
  const plans = lookup?.kind === "resolved" ? lookup.plans : [];
  const code = appNames.includes("claude-code");
  const desktop = appNames.includes("claude-ai");
  const app = appOf(target, code !== desktop ? (code ? "code" : "desktop") : defaultClaudeApp(plans));
  return { app, bundled: !!planOf(plans, app)?.bundled };
}

/** つなぐまでの 3 つの手順（#988）。 */
export type ConnectStep = "register" | "ask" | "approve";
export const CONNECT_STEPS: readonly ConnectStep[] = ["register", "ask", "approve"];

/** 今どの段か。手で貼る内容をコピーしただけ・相手の登録画面を開いただけでは、登録はまだ済んでいない。 */
export function connectStep(s: { registered: boolean; pendingApprovals: number }): ConnectStep {
  if (s.pendingApprovals > 0) return "approve";
  return s.registered ? "ask" : "register";
}

/** 実行するコマンドの全文（OS ごとの引用）。古い登録を消す手順があれば先に並ぶ。 */
export function commandLines(os: InstallOs, action: Extract<AiAppPlan["action"], { kind: "command" }>): string[] {
  return action.steps.map((args) => formatArgv(os, [action.program, ...args]));
}

/** 手で貼るとき、`claude` コマンドの無い PC（#1005）では実際の場所つきのコマンドを使う。null = いつもの登録内容でよい。 */
export function bundledCommand(os: InstallOs, plan: AiAppPlan | null): string | null {
  return plan?.bundled && plan.action.kind === "command" ? commandLines(os, plan.action).join("\n") : null;
}

/** 見せるためだけの短い書き方: ホームフォルダを ~ に。 */
export function shortPath(path: string): string {
  return path.replace(/^(\/Users\/[^/]+|\/home\/[^/]+|\/root|[A-Za-z]:\\Users\\[^\\]+)(?=[\\/])/, "~");
}

export interface RegisterFailure {
  key: "ranFailed" | "timedOut" | "spawnFailed" | "writeFailed" | "notFound" | "unreadable" | "ipcError";
  params: { code?: string; error?: string; path?: string };
  /** コマンドの出力（そのまま見せる）。 */
  output: string;
}

/** null = 登録できた。 */
export function registerFailure(r: RegisterResult): RegisterFailure | null {
  switch (r.kind) {
    case "written":
      return null;
    case "ran": {
      if (r.exitCode === 0 && !r.timedOut) return null;
      const output = [r.stderr.trim(), r.stdout.trim()].filter(Boolean).join("\n");
      return r.timedOut ? { key: "timedOut", params: {}, output } : { key: "ranFailed", params: { code: r.exitCode === null ? "—" : String(r.exitCode) }, output };
    }
    case "spawnFailed":
      return { key: "spawnFailed", params: { error: r.error }, output: "" };
    case "writeFailed":
      return { key: "writeFailed", params: { error: r.error, path: shortPath(r.path) }, output: "" };
    case "manual":
      return { key: r.reason, params: { error: r.detail, path: shortPath(r.path) }, output: "" };
    case "error":
      return { key: "ipcError", params: { error: r.error }, output: "" };
  }
}
