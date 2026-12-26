/**
 * CollabRegistration (#520): the strings to paste by hand, under つながらないとき → 詳細. Locks:
 *  1. before the install lookup resolves (SSR / first paint) the launcher form is shown — never a half path.
 *  2. the browser-mode lookup reports `browser` (no fake paths), so the panel can say why it is generic.
 *  3. ja/en both carry the collabPanel keys (parity is locked in collab-panel-stdio-front.test.tsx).
 * That the drawer is reachable whatever the host's state is, is in connect-drawer-978.test.tsx.
 */
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import "../src/i18n";
import CollabRegistration from "../src/components/CollabRegistration";
import { STDIO_SNIPPET, DESKTOP_JSON_SNIPPET } from "../src/components/collab-panel-snippets";
import { lookupMcpInstall } from "../src/ipc/mcp-install";
import ja from "../src/i18n/locales/ja.json";
import en from "../src/i18n/locales/en.json";

const esc = (s: string) => s.replace(/"/g, "&quot;");

describe("CollabRegistration (= 詳細の手で貼る文字列): first paint (lookup unresolved)", () => {
  const html = renderToStaticMarkup(<CollabRegistration />);

  it("shows the launcher form — never a partially-built path — and no source hint yet", () => {
    expect(html).toContain(STDIO_SNIPPET);
    expect(html).toContain(esc(DESKTOP_JSON_SNIPPET));
    expect(html).not.toContain(ja.collabPanel.pathsBrowserHint);
    expect(html).not.toContain("node.exe");
  });

  it("the Copilot (~/.copilot/mcp-config.json) and mcp.json fragments are labelled", () => {
    expect(html).toContain(ja.connectTargets.copilotJsonLabel);
    expect(html).toContain(ja.collabPanel.mcpJsonLabel);
    expect(html).toContain("mcpServers");
  });

  it("no copied/failed notice before the user acts", () => {
    expect(html).not.toContain(ja.connectTargets.copiedNotice);
    expect(html).not.toContain(ja.collabPanel.copyFailedNotice);
  });
});

describe("lookupMcpInstall (ipc, dual-mode)", () => {
  it("reports `browser` outside Tauri instead of inventing paths", async () => {
    expect(await lookupMcpInstall()).toEqual({ kind: "browser" });
  });
});

describe("i18n: the #520 keys exist in both locales with their placeholders", () => {
  const keys = ["copyFailedNotice", "mcpJsonLabel", "pathsLauncherHint", "pathsRealHint", "pathsBrowserHint", "pathsErrorHint"] as const;
  it.each(keys)("%s is a non-empty string in ja and en", (k) => {
    expect(typeof ja.collabPanel[k]).toBe("string");
    expect(ja.collabPanel[k].length).toBeGreaterThan(0);
    expect(typeof en.collabPanel[k]).toBe("string");
    expect(en.collabPanel[k].length).toBeGreaterThan(0);
  });
  it("interpolation placeholders match across locales", () => {
    for (const k of ["pathsLauncherHint", "pathsRealHint", "pathsErrorHint"] as const) {
      const ph = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
      expect(ph(en.collabPanel[k])).toEqual(ph(ja.collabPanel[k]));
      expect(ph(ja.collabPanel[k]).length).toBeGreaterThan(0);
    }
  });
});
