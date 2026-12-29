// Guards the "bundle the MCP CLI into the app" contract (ADR-0022): an upstream agent must be able to
// drive a PACKAGED Alledito install with no source build and no system Node. That requires (1) a
// SELF-CONTAINED cli.cjs (all deps inlined except mermaid's lazily reached layouts — elkjs and the 12.4
// grid/layered chunks, see the #642 ratchet below — unlike the dev `build:mcp` which externalizes
// node_modules), (2) it shipped as a bundle resource, (3) wired into beforeBuildCommand, and (4) a
// PATH launcher that finds the bundled node + cli.cjs through Homebrew's symlink.
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, existsSync, statSync, mkdtempSync, copyFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { execFileSync, spawn } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

// The subset of a tools/call reply we assert on.
interface ToolReply {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
}

// The subset of a JSON-RPC `initialize` reply we assert on.
interface InitResponse {
  result?: { serverInfo?: { name?: string }; capabilities?: Record<string, unknown> };
}

describe("MCP CLI bundling — config consistency", () => {
  const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };

  it("build:mcp:bundled produces a self-contained cli.cjs (no --packages=external)", () => {
    const s = pkg.scripts["build:mcp:bundled"];
    expect(s, "build:mcp:bundled script must exist").toBeTruthy();
    expect(s).toContain("dist/mcp/cli.cjs");
    expect(s).toContain("--format=cjs");
    // The whole point: deps are INLINED so the app needs no node_modules. --packages=external would
    // reintroduce runtime requires that break in the bundle.
    expect(s).not.toContain("--packages=external");
  });

  it("beforeBuildCommand builds the bundled CLI so the resource exists before packaging", () => {
    const conf = JSON.parse(read("src-tauri/tauri.conf.json")) as { build: { beforeBuildCommand: string } };
    expect(conf.build.beforeBuildCommand).toContain("build:mcp:bundled");
  });

  it("the bundle overlay ships cli.cjs; the macOS platform config ships the launcher (#537)", () => {
    const overlay = JSON.parse(read("src-tauri/tauri.bundle.conf.json")) as {
      bundle: { resources: Record<string, string> };
    };
    expect(overlay.bundle.resources["../dist/mcp/cli.cjs"]).toBe("cli.cjs");
    // Tauri auto-merges src-tauri/tauri.macos.conf.json (also under `--config`), so the sh launcher only
    // lands in the macOS Contents/Resources the cask points at — not in the Windows install dir on PATH.
    const mac = JSON.parse(read("src-tauri/tauri.macos.conf.json")) as {
      bundle: { resources: Record<string, string> };
    };
    expect(mac.bundle.resources["../scripts/alledito-mcp"]).toBe("alledito-mcp");
  });

  it("the launcher execs the bundled node + cli.cjs and survives the Homebrew symlink", () => {
    const wrapper = read("scripts/alledito-mcp");
    expect(wrapper).toContain("cli.cjs");
    expect(wrapper).toContain("MacOS/node"); // bundled node, sibling of Resources
    expect(wrapper).toContain('while [ -h "$target" ]'); // follows the brew bin symlink to the real app
    expect(wrapper).toMatch(/exec .*node.* .*cli/);
  });
});

describe("MCP CLI bundling — Homebrew cask + release safety (adversarial-review regressions)", () => {
  const cask = read("packaging/homebrew/Casks/alledito.rb");

  it("puts the launcher on PATH via a binary stanza", () => {
    expect(cask).toMatch(/binary\s+["'][^"']*alledito-mcp["']/);
  });

  it("also links the command's former name, slidecraft-mcp, and clears both links before an upgrade (ADR-0055)", () => {
    expect(cask).toMatch(/binary\s+"[^"]*\/alledito-mcp", target: "slidecraft-mcp"/);
    for (const name of ["alledito-mcp", "slidecraft-mcp"])
      expect(cask).toContain(`FileUtils.rm_f "#{HOMEBREW_PREFIX}/bin/${name}"`);
  });

  it("does NOT use set_permissions (not a valid postflight method) — uses system_command chmod", () => {
    expect(cask).not.toContain("set_permissions");
    expect(cask).toMatch(/system_command\s+["']\/bin\/chmod["']/);
  });

  it("update-cask.mjs refuses to pair the launcher stanza with a pre-v0.1.1 version", () => {
    const upd = read("scripts/update-cask.mjs");
    // The fail-closed guard must exist so a v0.1.0 .dmg (no wrapper) can never get the binary stanza.
    expect(upd).toContain("MIN_LAUNCHER_VERSION");
    expect(upd).toMatch(/alledito-mcp/); // detects the stanza it is guarding against
  });
});

describe("MCP CLI bundling — the bundled server actually runs standalone", () => {
  const out = join(root, "dist/mcp/cli.cjs");

  beforeAll(() => {
    // Build the real artifact via the real script so we test what ships, not a re-derived command.
    execFileSync("npm", ["run", "build:mcp:bundled"], { cwd: root, stdio: "pipe" });
    expect(existsSync(out)).toBe(true);
  });

  it("starts with a bare node (no node_modules resolution) and answers MCP initialize", async () => {
    const { stderr, response } = await runInitialize(out);
    // The failure mode we're guarding: an externalized dep would crash the process before any reply.
    expect(stderr).not.toMatch(/Cannot find module|MODULE_NOT_FOUND/);
    expect(response?.result?.serverInfo?.name).toBe("alledito");
    expect(Object.keys(response?.result?.capabilities ?? {})).toEqual(
      expect.arrayContaining(["tools", "resources"]),
    );
  });

  it("#642: answers initialize from an isolated dir with no node_modules anywhere above it", async () => {
    // `cwd` alone does not isolate: Node resolves require() from the FILE's location, so dist/mcp/cli.cjs
    // can still reach the repo's node_modules. Copy it under the OS temp dir (outside the repo) so a
    // top-level require of an --external dep (elkjs) would crash here. elkjs is only reached through
    // mermaid's lazy ELK-layout import, which the MCP server never runs.
    const dir = mkdtempSync(join(tmpdir(), "alledito-cli-isolated-"));
    try {
      expect(existsSync(join(dir, "node_modules"))).toBe(false);
      const copy = join(dir, "cli.cjs");
      copyFileSync(out, copy);
      const { stderr, response } = await runInitialize(copy);
      expect(stderr).not.toMatch(/Cannot find module|MODULE_NOT_FOUND/);
      expect(response?.result?.serverInfo?.name).toBe("alledito");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("#518: answers Claude Code's `server/discover` probe (top-level _meta) BEFORE initialize, not silence", async () => {
    // The real repro from the Issue: the 2026-07-28 version probe as the very first line on stdin.
    // Before the fix the SDK's strict schema dropped it on deserialisation and nothing came back.
    const probe = {
      jsonrpc: "2.0", id: 1, method: "server/discover", params: {},
      _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" },
    };
    const { response } = await runInitialize(out, probe);
    expect(response).toEqual({ jsonrpc: "2.0", id: 1, error: { code: -32601, message: "Method not found" } });
  });

  it("#908: a 2026-07-28 client (probe first, as the SDK's 'auto' does) is served as modern; tools list and a call work", async () => {
    const client = new Client({ name: "vitest-908", version: "0" }, { versionNegotiation: { mode: "auto" } });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [out], stderr: "pipe" }));
    try {
      expect(client.getProtocolEra()).toBe("modern");
      const names = (await client.listTools()).tools.map((t) => t.name);
      expect(names).toContain("bootstrap");
      const info = (await client.callTool({ name: "get_project_info", arguments: {} })) as ToolReply;
      expect(info.content[0]?.type).toBe("text");
    } finally {
      await client.close();
    }
  }, 60_000);

  it("#908: SLIDECRAFT_MCP_PROTOCOL=legacy keeps the 2025-only front (the escape hatch) — the same client falls back to initialize", async () => {
    const client = new Client({ name: "vitest-908-legacy", version: "0" }, { versionNegotiation: { mode: "auto" } });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [out], stderr: "pipe", env: { ...process.env, SLIDECRAFT_MCP_PROTOCOL: "legacy" } as Record<string, string> }));
    try {
      expect(client.getProtocolEra()).toBe("legacy");
      expect((await client.listTools()).tools.map((t) => t.name)).toContain("bootstrap");
    } finally {
      await client.close();
    }
  }, 60_000);

  it("#819: renders a slide (get_slide_html, the SSR that get_slide_image/get_deck_image shoot) — no 'React is not defined'", async () => {
    // vitest compiles JSX itself (automatic runtime), so only the BUILT bundle shows the classic-JSX crash.
    // ASCII text: no CJK font is embedded at all. The Japanese case (#833, subset font) is the next test.
    const client = new Client({ name: "vitest-819", version: "0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [out], stderr: "pipe" }));
    try {
      const template = readFileSync(join(root, "tests/fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx"));
      const markdown = "# Quarterly review\n\n---\n\n# Current state\n\n- Revenue grew 120% year over year";
      const created = (await client.callTool({
        name: "new_project",
        arguments: { templateBase64: template.toString("base64"), markdown },
      })) as ToolReply;
      expect(created.isError, created.content[0]?.text).toBeFalsy();
      const res = (await client.callTool({ name: "get_slide_html", arguments: { index: 1 } })) as ToolReply;
      expect(res.isError, res.content[0]?.text).toBeFalsy();
      expect(JSON.parse(res.content[0]!.text!) as string).toContain("Revenue grew 120% year over year");
    } finally {
      await client.close();
    }
  }, 60_000);

  it("ADR-0051: an export without --root lands in the user's documents folder, and --no-fs writes nothing", async () => {
    const home = mkdtempSync(join(tmpdir(), "alledito-home-"));
    const run = async (args: string[]): Promise<Record<string, unknown>> => {
      const client = new Client({ name: "vitest-0051", version: "0" });
      const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, ".config") } as Record<string, string>;
      await client.connect(new StdioClientTransport({ command: process.execPath, args: [out, ...args], env, stderr: "pipe" }));
      try {
        await client.callTool({ name: "use_template", arguments: { id: "midnight", markdown: "# Quarterly review" } });
        return JSON.parse(((await client.callTool({ name: "export_pptx", arguments: {} })) as ToolReply).content[0]!.text!) as Record<string, unknown>;
      } finally {
        await client.close();
      }
    };
    try {
      expect(await run(["--no-fs"])).toMatchObject({ ok: false, code: "no-output-folder" });
      expect(readdirSync(home).filter((n) => n === "Documents")).toEqual([]);
      if (process.platform === "win32") return; // Windows' own documents folder is not under HOME
      const { file } = await run([]);
      expect(String(file)).toMatch(/Documents[\\/]Alledito[\\/]Quarterly review\.pptx$/);
      expect(readFileSync(String(file)).subarray(0, 2).toString()).toBe("PK");
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }, 60_000);

  it("#833: a Japanese slide's get_slide_html stays far under the MCP SDK client's 10MB stdio buffer, fonts still embedded", async () => {
    // Before #833 the page embedded the WHOLE Noto Sans JP variable font (~9.6MB → ~12.8MB of base64 on
    // one JSON-RPC line) and the SDK client closed the connection (`ReadBuffer exceeded maximum size`).
    // Now the embedded face is subset to the characters the page draws. cwd = repo root, so public/fonts
    // and the harfbuzz wasm resolve as in a dev checkout (the shipped layout: tests/mcp-font-assets.test.ts).
    const client = new Client({ name: "vitest-833", version: "0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [out], cwd: root, stderr: "pipe" }));
    try {
      const template = readFileSync(join(root, "tests/fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx"));
      const markdown = "# 四半期レビュー\n\n---\n\n# 現状\n\n- 売上は前年比 120% に成長した\n- **重点施策**は新規顧客の獲得";
      const created = (await client.callTool({
        name: "new_project",
        arguments: { templateBase64: template.toString("base64"), markdown },
      })) as ToolReply;
      expect(created.isError, created.content[0]?.text).toBeFalsy();
      const res = (await client.callTool({ name: "get_slide_html", arguments: { index: 1, full: true } })) as ToolReply;
      expect(res.isError, res.content[0]?.text).toBeFalsy();
      const text = res.content[0]!.text!;
      expect(text.length).toBeLessThan(MAX_CJK_SLIDE_HTML_CHARS);
      const html = JSON.parse(text) as string;
      expect(html).toContain("売上は前年比 120% に成長した");
      expect(html).toMatch(/@font-face\{font-family:"[^"]+";font-weight:100 900;/); // still self-contained
    } finally {
      await client.close();
    }
  }, 60_000);
});

/** #833 ceiling for one Japanese slide's get_slide_html reply: 1/10 of the SDK client's 10,485,760-byte
 *  stdio read buffer, so a text-heavy slide keeps a wide margin (the measured size is in the PR). */
const MAX_CJK_SLIDE_HTML_CHARS = 1_048_576;

// #642 ratchet: mermaid 12 lazily imports elkjs (ELK layout, ~3.5MB). We pin layout:"dagre" and the MCP
// server never lays out a diagram, so both node bundles keep elkjs --external. The size cap is the
// mermaid-12 + external-elkjs size measured in PR #772 (13,289,243 B) plus ~1.6% headroom; raise it only
// deliberately (and say why in the PR) — it exists so the next silent +4MB shows up as a red test.
// #858 赤丸・赤枠（PR #864・#878）: 図への強調（figure-marks*）とスクショへの吸着（image-snap・PNG 読み取り・
// MCP snap_mark / get_image_grid）で約 +20KB。main の伸びと合わせて 13,505,362 B になり上限を越えたため、意図した
// 機能追加として 13,600,000 へ上げる（elkjs 級の無言の +4MB は引き続き赤になる）。
// #908（ADR-0045 D3）: 入口が MCP 2026-07-28 も受ける（serveStdio・subscriptions/listen の配送・新版の HTTP 転送）
// ことで cli.cjs が約 +27KB（13,577,842 → 13,605,172 B）になり上限を越えたため、意図した機能追加として 13,700,000 へ上げる。
// v0.6.0 前の UI 確認の修正: 直前の main は 13,695,815 B で余裕が 4KB しか無く、#977（本文の行間・縦位置）の約 +5.7KB で
// 13,701,489 B になり上限を越えた。続く #975（手順の矢印）の約 +1.2KB も含む意図した追加として 13,800,000 へ上げる。
// #1062 グラフの種類（積み上げ・ウォーターフォール・ドーナツ・散布図など）: 2 本の PR の合計で約 +49KB（13,754,509 → 13,803,363 B） になり、
// 上限を越えた。意図した機能追加として 13,900,000 へ上げる。
// 0.7.0 の仕上げ（2026-12-28）: 直前の main は 13,895,701 B で余裕が 4KB しか無く、テンプレートの読み取り（#99・#1086・#1119・
// #1135・#1153）の約 +22KB で 13,917,994 B になり上限を越えた。依存は増えていない（伸びは全部このリポジトリのコード）。
// 0.7.0 に続けて入る PR の分も見て 14,100,000 へ上げる（elkjs 級の無言の +4MB は引き続き赤になる）。
// 0.7.0 の 5 組目（ページ番号・代替テキスト・図の置き場所の分け直しなど、自前のコードだけ。依存の追加なし）で 14,129,172 bytes。
// 残りの 0.7.0 の PR の分も見て 14,300,000 へ上げる。
// 0.7.0 の 12 組目（図と文の置き方・2×2 と計画の図・警告の判定など、自前のコードだけ。依存の追加なし）で 14,306,866 bytes。
// 残りの 0.7.0 の PR の分も見て 14,500,000 へ上げる。
const MAX_NODE_BUNDLE_BYTES = 14_500_000;
// A string only elkjs contains (its Java-transpiled package names); 362 occurrences when elkjs is inlined.
const ELK_MARKER = "org.eclipse.elk";
// mermaid 12.4 added two more lazily imported layouts, "grid" and "layered", as internal chunks
// (`./grid-<hash>.mjs`, `./render-<hash>.mjs`, ~460KB together). They are unreachable for the same reason
// as elkjs (layout pinned to "dagre", no diagram is laid out in the MCP server), so both bundles keep
// them --external. The markers are class/function names that exist only in those two chunks.
const MERMAID_LAZY_LAYOUT_EXTERNALS = ["--external:./grid-*.mjs", "--external:./render-*.mjs"];
const MERMAID_LAZY_LAYOUT_MARKERS = ["GridEdgeRoutingSession", "applyLayeredLineJumps"];

describe("#819 the dev ESM build compiles JSX with the automatic runtime too", () => {
  it("build:mcp passes --jsx=automatic", () => {
    const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    expect(pkg.scripts["build:mcp"]).toContain("--jsx=automatic");
  });
});

describe("MCP node bundles — elkjs stays external and the size is capped (#642)", () => {
  const bundles = [
    { script: "build:mcp:bundled", file: "dist/mcp/cli.cjs" },
    { script: "build:host", file: "dist/mcp/host.cjs" },
  ];

  beforeAll(() => {
    for (const b of bundles) execFileSync("npm", ["run", b.script], { cwd: root, stdio: "pipe" });
  }, 60_000);

  for (const b of bundles) {
    it(`${b.script} externalizes elkjs`, () => {
      const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
      expect(pkg.scripts[b.script]).toContain("--external:elkjs");
    });

    it(`${b.file} does not inline elkjs`, () => {
      expect(read(b.file).split(ELK_MARKER).length - 1).toBe(0);
    });

    it(`${b.script} externalizes mermaid's lazy grid/layered layouts`, () => {
      const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
      for (const flag of MERMAID_LAZY_LAYOUT_EXTERNALS) expect(pkg.scripts[b.script]).toContain(flag);
    });

    it(`${b.file} does not inline mermaid's grid/layered layouts`, () => {
      const src = read(b.file);
      for (const marker of MERMAID_LAZY_LAYOUT_MARKERS) expect(src.split(marker).length - 1, marker).toBe(0);
    });

    // #819: esbuild reads the root tsconfig.json (no `jsx`), not tsconfig.app.json's "react-jsx", so without
    // --jsx=automatic it emits classic `React.createElement(` against a React no bundled .tsx imports
    // (52 sites in cli.cjs before the fix, 0 after).
    it(`${b.script} compiles JSX with the automatic runtime (#819)`, () => {
      const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
      expect(pkg.scripts[b.script]).toContain("--jsx=automatic");
    });

    it(`${b.file} has no classic React.createElement calls (#819)`, () => {
      expect(read(b.file).split("React.createElement(").length - 1).toBe(0);
    });

    it(`${b.file} stays under ${MAX_NODE_BUNDLE_BYTES} bytes`, () => {
      expect(statSync(join(root, b.file)).size).toBeLessThanOrEqual(MAX_NODE_BUNDLE_BYTES);
    });
  }
});

// Spawn `node <cliCjs>` with its own directory as cwd, send one
// JSON-RPC request over stdio (an initialize by default), and resolve with the first JSON reply +
// collected stderr. The cwd does not isolate it from the repo's node_modules (Node resolves require()
// from the file's location); the #642 isolated-dir test copies cli.cjs out of the repo for that.
function runInitialize(cliCjs: string, request?: Record<string, unknown>): Promise<{ stderr: string; response: InitResponse | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliCjs], { cwd: dirname(cliCjs), stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
      resolve({ stderr: err, response: parseFirstJson(out) });
    }, 4000);
    child.stdout.on("data", (d) => {
      out += d;
      if (parseFirstJson(out)) {
        clearTimeout(timer);
        child.kill();
        resolve({ stderr: err, response: parseFirstJson(out) });
      }
    });
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    const req = request ?? {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "vitest", version: "0" } },
    };
    child.stdin.write(JSON.stringify(req) + "\n");
  });
}

function parseFirstJson(buf: string): InitResponse | null {
  const line = buf.split("\n").find((l) => l.trim().startsWith("{"));
  if (!line) return null;
  try {
    return JSON.parse(line) as InitResponse;
  } catch {
    return null;
  }
}
