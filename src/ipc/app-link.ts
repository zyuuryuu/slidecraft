/**
 * app-link.ts — #823: open an AI app's own MCP install link (Cursor / Grok Build), so the AI app asks the user and
 * registers SlideCraft itself. Only links under the prefixes below open (the desktop opener allowlist in
 * src-tauri/capabilities/default.json lists the same ones). Resolves false — never throws — when it could not open,
 * so the panel can offer the copy path instead.
 */
import { runningInTauri } from "./commands";

/** Cursor（Grok Build）の MCP install link（docs.grok.com/build/agents-window/mcp/install-links・2026-12-19 確認）。 */
export const CURSOR_INSTALL_PREFIX = "cursor://anysphere.cursor-deeplink/mcp/install?";

export const APP_LINK_PREFIXES: readonly string[] = [CURSOR_INSTALL_PREFIX];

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
