/**
 * #530 — 登録する起動（`slidecraft-mcp` か、同梱の node ＋ cli.cjs）を TS と Rust で一致させる（R8）。
 *  1. TS `serverArgv`（手で貼る文字列）== Rust `server_argv`（つなぐで登録するもの）。共有の fixture
 *     tests/fixtures/mcp-server-argv.json を両側が読む。
 *  2. 手で貼るコマンドは `serverArgv` ＋ `formatArgv` から作る。
 * つなぐの判断と失敗の見せ方は connect-view-979.test.ts、画面は connect-drawer-978.test.tsx。
 */
import { describe, it, expect } from "vitest";
import fixture from "./fixtures/mcp-server-argv.json";
import {
  buildRegistrationSnippets,
  formatArgv,
  serverArgv,
  type McpInstallInfo,
} from "../src/components/collab-panel-snippets";

const info = (c: (typeof fixture.cases)[number], os: McpInstallInfo["os"]): McpInstallInfo => ({
  os,
  launcherOnPath: c.launcherOnPath,
  nodePath: c.nodePath,
  cliPath: c.cliPath,
});

describe("serverArgv — agreement with Rust server_argv via the shared fixture (R8)", () => {
  it.each(fixture.cases)("$name", (c) => {
    for (const os of ["windows", "macos", "linux"] as const) {
      expect(serverArgv(info(c, os))).toEqual(c.expected);
    }
  });

  it("no install facts (browser / IPC failure) → the launcher word", () => {
    expect(serverArgv(null)).toEqual(["slidecraft-mcp"]);
  });

  it("the copy snippet is `claude mcp add slidecraft -- ` + formatArgv(serverArgv) on every case/OS", () => {
    for (const c of fixture.cases) {
      for (const os of ["windows", "macos", "linux"] as const) {
        const i = info(c, os);
        expect(buildRegistrationSnippets(i).claudeCode).toBe(`claude mcp add slidecraft -- ${formatArgv(os, serverArgv(i))}`);
      }
    }
  });
});
