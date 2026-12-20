// @vitest-environment jsdom
/**
 * connect-targets-823.test.ts — #823: 「外部の AI から使う」の接続先 4 つ（Claude／GitHub Copilot／VS Code + Copilot／
 * Cursor〔Grok Build〕）と、それぞれの登録内容（純関数）。ADR-0042 D2 の「未接続の顔」でも同じ部品を使う。
 *  1. 接続先は 4 つ・この順（Hick の予算 ≤ 4 に収まる）。
 *  2. Claude は Claude Code と Claude Desktop を中で出し分ける。既定は「claude が見つかれば Code、無ければ
 *     macOS/Windows は Desktop（.mcpb）、Linux は Code（Desktop が無い）」。
 *  3. 登録内容はどれも同じ起動の argv（serverArgv＝claude_register.rs と一致テスト済み）を指す（R8）。
 *     - Copilot CLI: `copilot mcp add slidecraft -- <argv>`（OS ごとの引用）
 *     - VS Code + Copilot / Copilot CLI 共通の ~/.copilot/mcp-config.json: mcpServers・type "stdio"・tools ["*"]
 *     - Cursor: cursor://anysphere.cursor-deeplink/mcp/install?name=slidecraft&config=<base64(JSON)>（URL エンコード）
 *  4. HTTP 直結は既定にしない（どの登録内容も URL やトークンを含まない）。
 *  5. 選んだ接続先は記憶し、壊れた値は既定（claude）に戻す。
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  CONNECT_TARGETS, CURSOR_INSTALL_PREFIX, copilotCliCommand, copilotConfigJson, cursorInstallLink, defaultClaudeApp,
  loadConnectTarget, saveConnectTarget, base64Utf8,
} from "../src/components/connect-targets";
import type { McpInstallInfo } from "../src/ipc/mcp-install";

const launcher: McpInstallInfo = { os: "macos", launcherOnPath: true, nodePath: "/x/node", cliPath: "/x/cli.cjs" } as McpInstallInfo;
const winReal: McpInstallInfo = {
  os: "windows", launcherOnPath: false, nodePath: "C:\\Program Files\\SlideCraft\\node.exe", cliPath: "C:\\Users\\山田\\cli.cjs",
} as McpInstallInfo;

describe("#823 接続先", () => {
  it("4 つ・この順", () => {
    expect(CONNECT_TARGETS).toEqual(["claude", "copilot", "vscode", "cursor"]);
  });

  it("Claude の既定: claude があれば Code、無ければ macOS/Windows は Desktop、Linux と不明は Code", () => {
    expect(defaultClaudeApp("macos", true)).toBe("code");
    expect(defaultClaudeApp("windows", true)).toBe("code");
    expect(defaultClaudeApp("macos", false)).toBe("desktop");
    expect(defaultClaudeApp("windows", false)).toBe("desktop");
    expect(defaultClaudeApp("linux", false)).toBe("code");
    expect(defaultClaudeApp(null, false)).toBe("code");
  });
});

describe("#823 登録内容（どれも同じ起動の argv を指す）", () => {
  it("Copilot CLI のコマンド: 起動語のとき 1 語、実パスは OS ごとに引用", () => {
    expect(copilotCliCommand(null)).toBe("copilot mcp add slidecraft -- slidecraft-mcp");
    expect(copilotCliCommand(launcher)).toBe("copilot mcp add slidecraft -- slidecraft-mcp");
    expect(copilotCliCommand(winReal)).toBe('copilot mcp add slidecraft -- "C:\\Program Files\\SlideCraft\\node.exe" C:\\Users\\山田\\cli.cjs');
  });

  it("~/.copilot/mcp-config.json の断片: mcpServers・type stdio・tools [*]", () => {
    expect(JSON.parse(copilotConfigJson(null))).toEqual({
      mcpServers: { slidecraft: { type: "stdio", command: "slidecraft-mcp", tools: ["*"] } },
    });
    expect(JSON.parse(copilotConfigJson(winReal))).toEqual({
      mcpServers: { slidecraft: { type: "stdio", command: winReal.nodePath, args: [winReal.cliPath], tools: ["*"] } },
    });
  });

  it("Cursor の install link: name=slidecraft と base64(JSON) の config（非 ASCII のパスも壊れない）", () => {
    for (const info of [null, winReal]) {
      const link = cursorInstallLink(info);
      expect(link.startsWith(CURSOR_INSTALL_PREFIX)).toBe(true);
      const q = new URLSearchParams(link.slice(CURSOR_INSTALL_PREFIX.length));
      expect(q.get("name")).toBe("slidecraft");
      const json = new TextDecoder().decode(Uint8Array.from(atob(q.get("config")!), (c) => c.charCodeAt(0)));
      const want = info ? { type: "stdio", command: info.nodePath, args: [info.cliPath] } : { type: "stdio", command: "slidecraft-mcp" };
      expect(JSON.parse(json)).toEqual(want);
    }
  });

  it("base64Utf8 は UTF-8 のバイト列を符号化する（btoa は非 Latin-1 で落ちる）", () => {
    expect(base64Utf8("山田")).toBe(Buffer.from("山田", "utf8").toString("base64"));
  });

  it("HTTP 直結を既定にしない（URL・トークン・--transport を含まない）", () => {
    for (const s of [copilotCliCommand(winReal), copilotConfigJson(winReal), cursorInstallLink(winReal)]) {
      expect(s).not.toMatch(/127\.0\.0\.1|Bearer|--transport/);
    }
  });
});

describe("#823 選んだ接続先の記憶", () => {
  beforeEach(() => localStorage.clear());
  it("保存した値を読み、無い・壊れた値は claude", () => {
    expect(loadConnectTarget()).toBe("claude");
    saveConnectTarget("cursor");
    expect(loadConnectTarget()).toBe("cursor");
    localStorage.setItem("slidecraft_connect_target", "gemini");
    expect(loadConnectTarget()).toBe("claude");
  });
});

describe("#823 opener の許可リストと app-link の接頭辞が一致する（R8）", () => {
  it("APP_LINK_PREFIXES のどれも capabilities/default.json の opener:allow-open-url に「接頭辞*」で載っている", async () => {
    const { readFileSync } = await import("fs");
    const { APP_LINK_PREFIXES } = await import("../src/ipc/app-link");
    const caps = JSON.parse(readFileSync("src-tauri/capabilities/default.json", "utf8")) as {
      permissions: Array<string | { identifier: string; allow?: Array<{ url: string }> }>;
    };
    const opener = caps.permissions.find((p) => typeof p !== "string" && p.identifier === "opener:allow-open-url");
    const urls = typeof opener === "object" ? (opener.allow ?? []).map((a) => a.url) : [];
    for (const p of APP_LINK_PREFIXES) expect(urls).toContain(`${p}*`);
  });
});
