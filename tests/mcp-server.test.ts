/**
 * mcp-server.test.ts — drives the real MCP server through an in-memory client↔server pair
 * (no subprocess, no build): list tools, run the open→edit→validate→export loop over the
 * protocol, and confirm GUARD failures surface as modeled { ok:false, code } results (isError is
 * reserved for unmodeled crashes) — the error-contract unification.
 *
 * `connect()` calls `buildServer(createSession(null))` with NO explicit `host` — that's stdio's
 * shape (cli.ts), so this is really the SOLO control plane (ADR-0033 D1: `createSoloHostContext`
 * minted internally by `buildServer`), same commitMutation/undo as the collab host, pinned to one
 * doc. Hence undo/redo round-trips below even with no host object in sight.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/client";
import { loadTemplate } from "../src/engine/template-loader";
import { bundleProject } from "../src/engine/project-io";
import { parseMd } from "../src/engine/md-parser";
import { createSession } from "../src/mcp/session";
import { buildServer } from "../src/mcp/server";

const DECK_MD = "# 表紙\n\n## サブ\n\n---\n\n# 中身\n\n- 速度: 0.8秒\n- 重量: 1.2kg";

let bundleB64: string;
let templateB64: string;
beforeAll(async () => {
  const tBytes = readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx"));
  templateB64 = tBytes.toString("base64");
  const template = await loadTemplate(tBytes);
  const bytes = await bundleProject(parseMd(DECK_MD), template, { templateName: "T", savedAt: "2026-06-28T00:00:00Z" });
  bundleB64 = Buffer.from(bytes).toString("base64");
});

async function connect(): Promise<Client> {
  const server = buildServer(createSession(null));
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await server.connect(serverT);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientT);
  return client;
}

type CallRes = { content: Array<{ text?: string }>; isError?: boolean };
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const res = (await client.callTool({ name, arguments: args })) as unknown as CallRes;
  const text = res.content[0]?.text ?? "null";
  // error results carry a plain message (not JSON); success results carry result JSON.
  return res.isError ? { data: text, isError: true } : { data: JSON.parse(text) as unknown, isError: false };
}

describe("mcp server (in-memory client↔server pair)", () => {
  it("lists the deterministic tool surface", async () => {
    const client = await connect();
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const n of ["open_project", "new_project", "get_deck_issues", "set_slide_markdown", "split_overflowing_slides", "convert_bullets_to_table", "set_slide_diagram", "apply_design_intent", "validate_deck", "export_pptx"]) {
      expect(names).toContain(n);
    }
  });

  it("apply_design_intent is wired (figureless slide → ok:false, not a thrown error)", async () => {
    const client = await connect();
    await call(client, "open_project", { dataBase64: bundleB64 });
    const res = await call(client, "apply_design_intent", { index: 0, intent: '[{"op":"relayout","direction":"LR"}]' });
    expect(res.isError).toBe(false); // a rejected intent is a normal result, not a transport error
    expect((res.data as { ok: boolean }).ok).toBe(false);
  });

  it("open → get_slide_markdown → apply_slide_markdown → validate round trip", async () => {
    const client = await connect();
    const opened = (await call(client, "open_project", { dataBase64: bundleB64 })).data as { slideCount: number };
    expect(opened.slideCount).toBeGreaterThan(1);

    const slideMd = (await call(client, "get_slide_markdown", { index: 1 })).data as string;
    expect(slideMd).toContain("速度");

    const applied = (await call(client, "set_slide_markdown", { index: 1, markdown: "# 差替\n\n- 一点" })).data as { ok: boolean };
    expect(applied.ok).toBe(true);
    expect((await call(client, "get_slide_markdown", { index: 1 })).data).toContain("差替"); // the answer no longer echoes what was sent (ADR-0051)

    const v = (await call(client, "validate_deck")).data as { ok: boolean; exportReadiness: string };
    expect(v.ok).toBe(true);
    expect(v.exportReadiness).toBe("native-ok");
  });

  it("new_project creates a fitted deck from a template + Markdown (the bring-template entry)", async () => {
    const client = await connect();
    const r = (await call(client, "new_project", { templateBase64: templateB64, markdown: "# A\n\n---\n\n# B\n\n- x\n- y" })).data as { slideCount: number };
    expect(r.slideCount).toBeGreaterThan(1);
    const v = (await call(client, "validate_deck")).data as { ok: boolean };
    expect(v.ok).toBe(true);
  });

  it("export_pptx returns base64 PK-zip bytes (headless native export)", async () => {
    const client = await connect();
    await call(client, "open_project", { dataBase64: bundleB64 });
    const exp = (await call(client, "export_pptx", { includeBase64: true })).data as { dataBase64: string };
    const bytes = Buffer.from(exp.dataBase64, "base64");
    expect(bytes.length).toBeGreaterThan(1000);
    expect(bytes[0]).toBe(0x50); // 'P'
    expect(bytes[1]).toBe(0x4b); // 'K' → valid OOXML zip
  });

  it("guard failure (out-of-range slide) → modeled {ok:false, code}, NOT isError", async () => {
    const client = await connect();
    await call(client, "open_project", { dataBase64: bundleB64 });
    const res = await call(client, "get_slide_markdown", { index: 99 });
    expect(res.isError).toBe(false); // a guard rejection is a normal result, not a transport/crash error
    const d = res.data as { ok: boolean; error: string; code?: string };
    expect(d.ok).toBe(false);
    expect(d.error).toMatch(/範囲外/);
    expect(d.code).toBe("index-out-of-range");
  });

  it("guard failure (read before open) → {ok:false, code:project-not-opened}", async () => {
    const client = await connect();
    const res = await call(client, "get_deck");
    expect(res.isError).toBe(false);
    const d = res.data as { ok: boolean; error: string; code?: string };
    expect(d.ok).toBe(false);
    expect(d.code).toBe("project-not-opened");
    expect(d.error).toMatch(/開かれていません/);
  });

  it("guard failure on a STRUCTURE op (delete out-of-range) → {ok:false, code:index-out-of-range}", async () => {
    const client = await connect();
    await call(client, "open_project", { dataBase64: bundleB64 });
    const res = await call(client, "delete_slide", { index: 999 });
    expect(res.isError).toBe(false);
    const d = res.data as { ok: boolean; code?: string };
    expect(d.ok).toBe(false);
    expect(d.code).toBe("index-out-of-range");
  });

  it("exposes deck state as MCP resources (list + read reflect the open project)", async () => {
    const client = await connect();
    await call(client, "open_project", { dataBase64: bundleB64 });

    const uris = (await client.listResources()).resources.map((r) => r.uri);
    for (const u of ["deck://current", "deck://markdown", "deck://issues", "deck://capabilities", "deck://info"]) {
      expect(uris).toContain(u);
    }
    // per-slide resources are listed dynamically from the open deck
    expect(uris).toContain("slide://0/markdown");

    const deck = JSON.parse((await client.readResource({ uri: "deck://current" })).contents[0].text as string) as { slides: unknown[] };
    expect(deck.slides.length).toBeGreaterThan(1);

    const diag = JSON.parse((await client.readResource({ uri: "deck://issues" })).contents[0].text as string) as { budget: unknown; issues: unknown[] };
    expect(Array.isArray(diag.issues)).toBe(true);
    expect("budget" in diag).toBe(true); // capacity surfaced alongside the issues

    const slide1 = (await client.readResource({ uri: "slide://1/markdown" })).contents[0].text as string;
    expect(slide1).toMatch(/速度|中身/); // the content slide round-trips through the resource
  });

  it("a resource read before open surfaces the engine's not-opened error (never a fake-empty deck)", async () => {
    const client = await connect(); // fresh session, nothing opened
    await expect(client.readResource({ uri: "deck://current" })).rejects.toThrow(/開かれていません/);
  });

  it("solo stdio: open→edit→validate→export round-trips AND undo→redo the deck (single-doc history, ADR-0033 D1)", async () => {
    const client = await connect();
    await call(client, "open_project", { dataBase64: bundleB64 });
    const beforeEdit = (await call(client, "get_slide_markdown", { index: 1 })).data as string;
    expect(beforeEdit).toContain("速度");

    const applied = (await call(client, "set_slide_markdown", { index: 1, markdown: "# 差替\n\n- 一点" })).data as { ok: boolean };
    expect(applied.ok).toBe(true);
    expect((await call(client, "get_slide_markdown", { index: 1 })).data).toContain("差替"); // the answer no longer echoes what was sent (ADR-0051)

    const v = (await call(client, "validate_deck")).data as { ok: boolean };
    expect(v.ok).toBe(true);
    const exp = (await call(client, "export_pptx", { includeBase64: true })).data as { dataBase64: string };
    expect(Buffer.from(exp.dataBase64, "base64").length).toBeGreaterThan(1000);

    // server-side undo/redo work on solo stdio too — no second control plane needed for them.
    const u = (await call(client, "undo")).data as { ok: boolean };
    expect(u.ok).toBe(true);
    const afterUndo = (await call(client, "get_slide_markdown", { index: 1 })).data as string;
    expect(afterUndo).not.toContain("差替");
    expect(afterUndo).toContain("速度"); // the deck went all the way back to its opened state

    const r = (await call(client, "redo")).data as { ok: boolean };
    expect(r.ok).toBe(true);
    const afterRedo = (await call(client, "get_slide_markdown", { index: 1 })).data as string;
    expect(afterRedo).toContain("差替"); // and forward again to the edit
  });

  it("buildServer has no direct-Session mutate path — every mutation commits through commitMutation (ADR-0033 D1)", () => {
    const src = readFileSync(resolve(__dirname, "../src/mcp/server.ts"), "utf8");
    // The retired shape looked like `if (!host) { ... fn(session) ... }` — a second, host-less
    // mutate branch that bypassed commitMutation/undo entirely. Guard it stays gone.
    expect(src).not.toMatch(/if\s*\(\s*!host\s*\)/);
    expect(src).toContain("commitMutation");
    // The `mutate` closure must resolve an entry and commit through it, not call `fn(session)` on a
    // bare Session captured from buildServer's outer scope.
    expect(src).not.toMatch(/await\s+fn\(session\)/);
  });
});

// #298: solo stdio (no GUI ⇒ no register_templates) is the ONLY control plane for a bare `slidecraft
// serve` registration (e.g. Cursor). Its natural first move is "list → pick → start" — this used to
// dead-end on `template-registry-unavailable` because `host.templates` is never wired outside collab.
describe("solo template discovery (#298)", () => {
  it("list_templates with no GUI registry returns built-in presets instead of erroring", async () => {
    const client = await connect();
    const list = (await call(client, "list_templates")).data as { templates: { id: string; name: string; builtin: boolean }[] };
    expect(list.templates.length).toBeGreaterThan(0);
    expect(list.templates.every((t) => t.builtin)).toBe(true);
    expect(list.templates.map((t) => t.id)).toContain("midnight");
  });

  it("use_template(builtin id) mints a new project solo, via the create_template harness (R8: one generation path)", async () => {
    const client = await connect();
    const used = (await call(client, "use_template", { id: "midnight", markdown: "# 表紙\n\n---\n\n# 中身\n\n- x" })).data as { docId: string; slideCount: number };
    expect(used.docId).toBeTruthy();
    expect(used.slideCount).toBeGreaterThan(1);
    const md = (await call(client, "get_slide_markdown", { index: 1 })).data as string;
    expect(md).toContain("x");
  });

  it("use_template with an unknown id solo is never-silent (unknown-template), not template-registry-unavailable", async () => {
    const client = await connect();
    const r = (await call(client, "use_template", { id: "zzz" })).data as { ok: boolean; code: string };
    expect(r.ok).toBe(false);
    expect(r.code).toBe("unknown-template");
  });
});
