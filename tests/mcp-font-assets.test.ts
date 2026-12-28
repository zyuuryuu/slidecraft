// #904: the shipped MCP server (app resources / .mcpb) must carry the Noto fonts and the harfbuzz wasm, and
// find them beside itself. Before, both were looked up from the working directory only, so a shipped server
// embedded no font and Japanese slides were drawn with whatever font the OS had.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { MCP_FONT_ASSETS } from "../scripts/mcp-font-assets.mjs";
import { MCPB_TARGETS, mcpbFiles } from "../scripts/mcpb-manifest.mjs";
import { resolveFontSubsetSource } from "../src/engine/font-subset-plan";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

interface ToolReply {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
}

describe("MCP font assets — every distribution ships the same list (R8)", () => {
  it("the sources exist, and cover the font of every CJK class plus the wasm", () => {
    for (const { from } of MCP_FONT_ASSETS) expect(existsSync(join(root, from)), from).toBe(true);
    const shipped = MCP_FONT_ASSETS.map((a) => a.to);
    for (const c of ["gothic", "mincho"] as const) {
      const name = resolveFontSubsetSource(c, false).assetPath.split("/").pop();
      expect(shipped).toContain(`fonts/${name}`);
    }
    expect(shipped).toContain("fonts/harfbuzz-subset.wasm");
  });

  it("the app bundle puts them in fonts/ beside host.cjs and cli.cjs", () => {
    const conf = JSON.parse(readFileSync(join(root, "src-tauri/tauri.bundle.conf.json"), "utf8")) as {
      bundle: { resources: Record<string, string> };
    };
    const fonts = Object.entries(conf.bundle.resources).filter(([, to]) => to.startsWith("fonts/"));
    expect(Object.fromEntries(fonts)).toEqual(
      Object.fromEntries(MCP_FONT_ASSETS.map((a) => [`../${a.from}`, a.to])),
    );
  });

  it.each(Object.keys(MCPB_TARGETS))(".mcpb %s puts them in server/fonts/ beside cli.cjs", (target) => {
    expect(mcpbFiles(target)).toEqual(
      expect.arrayContaining(MCP_FONT_ASSETS.map((a) => ({ from: a.from, to: `server/${a.to}` }))),
    );
  });
});

describe("the built cli.cjs, laid out as shipped and run outside the repo", () => {
  let dir = "";
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "slidecraft-fonts-"));
    // Own outfile: other test files rebuild dist/mcp/cli.cjs in parallel.
    execFileSync("npm", ["run", "build:mcp:bundled", "--", `--outfile=${join(dir, "app", "cli.cjs")}`], { cwd: root, stdio: "pipe" });
    copyFileSync(join(dir, "app", "cli.cjs"), join(dir, "bare.cjs"));
    for (const a of MCP_FONT_ASSETS) {
      const dest = join(dir, "app", a.to);
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(join(root, a.from), dest);
    }
  }, 60_000);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  /** get_slide_html of a Japanese slide, from a server whose cwd is outside the repo. */
  async function japaneseSlideHtml(cli: string): Promise<string> {
    const client = new Client({ name: "vitest-904", version: "0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli], cwd: tmpdir(), stderr: "pipe" }));
    try {
      const template = readFileSync(join(root, "tests/fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx"));
      const created = (await client.callTool({
        name: "new_project",
        arguments: { templateBase64: template.toString("base64"), markdown: "# 現状\n\n- 売上は前年比 120% に成長した" },
      })) as ToolReply;
      expect(created.isError, created.content[0]?.text).toBeFalsy();
      const res = (await client.callTool({ name: "get_slide_html", arguments: { index: 0, full: true } })) as ToolReply;
      expect(res.isError, res.content[0]?.text).toBeFalsy();
      return JSON.parse(res.content[0]!.text!) as string;
    } finally {
      await client.close();
    }
  }

  it("embeds the Noto font, subset to the page (not the multi-MB source)", async () => {
    const html = await japaneseSlideHtml(join(dir, "app", "cli.cjs"));
    expect(html).toMatch(/@font-face\{font-family:"[^"]+";font-weight:100 900;/);
    expect(html.length).toBeLessThan(1_048_576);
  }, 60_000);

  it("without the fonts directory it still renders, embedding nothing (do-no-harm)", async () => {
    const html = await japaneseSlideHtml(join(dir, "bare.cjs"));
    expect(html).toContain("売上は前年比 120% に成長した");
    expect(html).not.toContain("@font-face");
  }, 60_000);
});
