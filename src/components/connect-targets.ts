/**
 * connect-targets.ts — #823: 「外部の AI から使う」の接続先 4 つと、それぞれの登録内容（純関数・DOM/Tauri なし）。
 * つなぐ窓（ConnectDrawer・#978）が使う。登録の実行は Rust（ai_app_register.rs・#979）で、ここの文字列は手で貼るとき用。
 *
 * 登録内容はどれも serverArgv（collab-panel-snippets.ts・Rust claude_register.rs と一致テスト済み）が返す同じ起動を指す
 * （R8）。HTTP 直結（URL＋トークン）はポートとトークンが起動ごとに変わるので既定にしない（ADR-0033・#283）。
 * 各 AI アプリの登録形式（2026-12-19 に公式ドキュメントで確認）:
 *  - GitHub Copilot CLI: `copilot mcp add NAME -- COMMAND [ARGS...]`（~/.copilot/mcp-config.json に書く）。
 *  - VS Code + Copilot: Copilot ハーネスは同じ ~/.copilot/mcp-config.json（`mcpServers`）を読む。エディタ側の
 *    `.vscode/mcp.json`／プロファイルの `servers` 形式（Local ハーネス）は 2027-02 に廃止予定なので使わない。
 *    type は MCP 標準の "stdio"（VS Code・Copilot CLI とも受け付ける）。
 *  - Cursor（2026-12 から Grok Build）: cursor://anysphere.cursor-deeplink/mcp/install?name=…&config=<base64(JSON)>。
 */
import type { McpInstallInfo } from "../ipc/mcp-install";
import { CLAUDE_APP_CODE_PREFIX, CLAUDE_CHAT_PREFIX, CLAUDE_CLI_PREFIX, CURSOR_INSTALL_PREFIX } from "../ipc/app-link";
import type { AiApp } from "../ipc/ai-apps";
import { buildRegistrationSnippets, formatArgv, serverArgv } from "./collab-panel-snippets";

export type ConnectTarget = "claude" | "copilot" | "vscode" | "cursor";
/** 並び順＝画面の順（Hick の予算 ≤ 4・ux-budget）。 */
export const CONNECT_TARGETS: readonly ConnectTarget[] = ["claude", "copilot", "vscode", "cursor"];

/** Claude の中の出し分け: Claude Code（`claude mcp add`）か Claude Desktop（設定ファイル。`.mcpb` でも入れられる）。 */
export type ClaudeApp = "code" | "desktop";

const NAME = "slidecraft";

function entry(info: McpInstallInfo | null): { command: string; args?: string[] } {
  const [command, ...args] = serverArgv(info);
  return args.length ? { command, args } : { command };
}

/** GitHub Copilot CLI の登録コマンド（OS ごとの引用）。 */
export function copilotCliCommand(info: McpInstallInfo | null): string {
  return `copilot mcp add ${NAME} -- ${formatArgv(info?.os ?? "linux", serverArgv(info))}`;
}

/** ~/.copilot/mcp-config.json に入れる断片（VS Code の Copilot と Copilot CLI が共通に読む）。 */
export function copilotConfigJson(info: McpInstallInfo | null): string {
  return JSON.stringify({ mcpServers: { [NAME]: { type: "stdio", ...entry(info), tools: ["*"] } } }, null, 2);
}

/** アプリごとに手で貼る内容（自動で登録できないとき）。JSON は Rust の ai_app_register.rs が書く 1 項目と同じ（R8）。 */
export function manualText(app: AiApp, info: McpInstallInfo | null): string {
  if (app === "claudeCode") return buildRegistrationSnippets(info).claudeCode;
  if (app === "copilot") return copilotCliCommand(info);
  if (app === "vscode") return copilotConfigJson(info);
  if (app === "cursor") return JSON.stringify({ mcpServers: { [NAME]: { type: "stdio", ...entry(info) } } }, null, 2);
  return buildRegistrationSnippets(info).mcpJson;
}

/** UTF-8 のバイト列を base64 に（btoa は Latin-1 以外で例外。Windows のユーザ名が日本語でも壊さない）。 */
export function base64Utf8(s: string): string {
  let bin = "";
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return btoa(bin);
}

export { CURSOR_INSTALL_PREFIX };

/** Cursor（Grok Build）の install link。開くと Cursor 側が確認してから登録する。 */
export function cursorInstallLink(info: McpInstallInfo | null): string {
  const config = base64Utf8(JSON.stringify({ type: "stdio", ...entry(info) }));
  return `${CURSOR_INSTALL_PREFIX}name=${NAME}&config=${encodeURIComponent(config)}`;
}

/** 頼む文を入れた状態で AI アプリを開くリンク（#988）。Claude だけにある。bundled = アプリの中の Claude Code しか無い PC（#1005）。 */
export function askLink(app: AiApp, bundled: boolean, ask: string): string | null {
  const q = `q=${encodeURIComponent(ask)}`;
  if (app === "claudeDesktop") return CLAUDE_CHAT_PREFIX + q;
  if (app === "claudeCode") return (bundled ? CLAUDE_APP_CODE_PREFIX : CLAUDE_CLI_PREFIX) + q;
  return null;
}

const TARGET_KEY = "slidecraft_connect_target";

/** 前に選んだ接続先。無い・読めない・知らない値は claude。 */
export function loadConnectTarget(): ConnectTarget {
  try {
    const v = localStorage.getItem(TARGET_KEY);
    return (CONNECT_TARGETS as readonly string[]).includes(v ?? "") ? (v as ConnectTarget) : "claude";
  } catch {
    return "claude";
  }
}

export function saveConnectTarget(t: ConnectTarget): void {
  try {
    localStorage.setItem(TARGET_KEY, t);
  } catch {
    /* storage blocked — the choice just isn't remembered */
  }
}
