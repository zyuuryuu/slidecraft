/**
 * app-link.ts — #823: open an AI app's own MCP install link (Cursor / Grok Build), so the AI app asks the user and
 * registers SlideCraft itself; #988: open Claude with a request already typed in (the user sends it). Only links under the prefixes below open (the desktop opener allowlist in
 * src-tauri/capabilities/default.json lists the same ones). Resolves false — never throws — when it could not open,
 * so the panel can offer the copy path instead.
 */
import { runningInTauri } from "./commands";

/** Cursor（Grok Build）の MCP install link（docs.grok.com/build/agents-window/mcp/install-links・2026-12-19 確認）。 */
export const CURSOR_INSTALL_PREFIX = "cursor://anysphere.cursor-deeplink/mcp/install?";

/** Claude のリンク（2026-12-26 に公式文書で確認）。どれも q の文を入力欄に入れるだけで、送るのは利用者。
 *  アプリ: support.claude.com/en/articles/14729294 ・ターミナル: code.claude.com/docs/en/deep-links */
export const CLAUDE_CHAT_PREFIX = "claude://claude.ai/new?";
export const CLAUDE_APP_CODE_PREFIX = "claude://code/new?";
export const CLAUDE_CLI_PREFIX = "claude-cli://open?";

export const APP_LINK_PREFIXES: readonly string[] = [CURSOR_INSTALL_PREFIX, CLAUDE_CHAT_PREFIX, CLAUDE_APP_CODE_PREFIX, CLAUDE_CLI_PREFIX];

export async function openAppLink(url: string): Promise<boolean> {
  if (!APP_LINK_PREFIXES.some((p) => url.startsWith(p))) return false;
  if (runningInTauri()) {
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(url);
      return true;
    } catch {
      return false;
    }
  }
  // Browser build: hand the custom scheme to the OS. A browser cannot tell whether an app took it.
  try {
    window.location.assign(url);
    return true;
  } catch {
    return false;
  }
}
