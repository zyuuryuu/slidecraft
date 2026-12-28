/**
 * mcp-context-budget.test.ts — ADR-0051: how much one AI session is given to read, held by a ceiling per answer.
 * Whatever a tool returns stays in the conversation and is paid for on every later turn, so the ceilings are a ratchet:
 * lower them freely, raise one only on purpose and say why in the PR. Characters stand in for tokens (no tokenizer in the
 * dependencies); 1 token ≈ 1.6-2 characters of this mix of Japanese and JSON.
 *
 * The second half is the owner's question: MORE templates and MORE layouts must not make the answers grow without end.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createSession } from "../src/mcp/session";
import { buildServer } from "../src/mcp/server";
import { DocRegistry, MemTemplateStore, type HostContext } from "../src/mcp/host-core";
import { listTemplates, TEMPLATE_LIST_MAX } from "../src/mcp/templates";
import { SERVER_INSTRUCTIONS } from "../src/mcp/instructions";
import { TOOL_PROFILES } from "../src/mcp/tool-profiles";

const read = (p: string) => readFileSync(resolve(__dirname, "..", p), "utf8");

async function connect(host?: HostContext): Promise<Client> {
  const server = buildServer(createSession(null), host ? { host, registerResources: false } : {});
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(a);
  return client;
}
async function text(c: Client, name: string, args: Record<string, unknown> = {}): Promise<string> {
  const r = (await c.callTool({ name, arguments: args })) as unknown as { content: { text?: string }[]; isError?: boolean };
  expect(r.isError, `${name}: ${r.content[0]?.text}`).toBeFalsy();
  return r.content.map((x) => x.text ?? "").join("");
}
const aiHost = (): HostContext => ({ registry: new DocRegistry(), active: () => undefined, setActive: () => {}, sharedOnly: true, templates: new MemTemplateStore() });

describe("ceilings per answer", () => {
  let c: Client;
  beforeAll(async () => {
    c = await connect();
  });

  it("tools/list of a collab AI, and the server's instructions", async () => {
    const ai = await connect(aiHost());
    const { tools } = await ai.listTools();
    expect(JSON.stringify(tools).length).toBeLessThanOrEqual(LIMIT.toolsList);
    expect(ai.getInstructions()).toBe(SERVER_INSTRUCTIONS);
    expect(Buffer.byteLength(SERVER_INSTRUCTIONS)).toBeLessThan(2048); // Claude Code cuts at 2KB
    for (const [name] of SERVER_INSTRUCTIONS.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)) expect(TOOL_PROFILES).toHaveProperty(name);
  });

  it("the first reads: bootstrap before a document, then use_template and get_authoring_guide", async () => {
    expect((await text(c, "bootstrap")).length).toBeLessThanOrEqual(LIMIT.bootstrapFirst);
    expect((await text(c, "use_template", { id: "builtin-pitch" })).length).toBeLessThanOrEqual(LIMIT.useTemplate);
    expect((await text(c, "get_authoring_guide")).length).toBeLessThanOrEqual(LIMIT.guide);
    expect((await text(c, "bootstrap")).length).toBeLessThanOrEqual(LIMIT.bootstrapOpen);
  });

  it("one edit of a long deck with many issues answers with that slide, not with the deck", async () => {
    await text(c, "use_template", { id: "builtin-gijutsu", markdown: read("samples/sample-deck.md") + "\n\n---\n\n- 題名の無いページ".repeat(6) });
    const issues = JSON.parse(await text(c, "get_deck_issues")) as { issues: { alsoOn?: number[] }[] };
    expect(issues.issues.reduce((n, i) => n + 1 + (i.alsoOn?.length ?? 0), 0)).toBeGreaterThan(5); // one sentence, several slides (ADR-0054)
    const r = await text(c, "set_slide_markdown", { index: 1, markdown: "# 背景\n\n- 需要が増えた\n- 人手が足りない" });
    const { diagnostics, otherIssues } = JSON.parse(r) as { diagnostics: unknown[]; otherIssues: number };
    expect(diagnostics.length + otherIssues).toBeGreaterThan(5); // nothing is hidden: the rest is counted
    expect(r.length).toBeLessThanOrEqual(LIMIT.edit);
  });

  it("a slide's HTML, the deck's HTML and an export stay readable: no fonts, no file contents, unless asked", async () => {
    await text(c, "use_template", { id: "builtin-gijutsu", markdown: read("samples/sample-deck.md") });
    const slide = JSON.parse(await text(c, "get_slide_html", { index: 1 })) as string;
    expect(slide.length).toBeLessThanOrEqual(LIMIT.slideHtml);
    expect(slide).toContain("full:true"); // it says what was left out
    expect(slide).not.toContain("@font-face{");
    const body = (h: string) => h.slice(h.indexOf("<body>"));
    expect(body(JSON.parse(await text(c, "get_slide_html", { index: 1, full: true })) as string)).toBe(body(slide)); // the same drawing
    const seen: number[] = [];
    for (let start: number | undefined = 0; start !== undefined; ) {
      const r = await text(c, "get_deck_html", { start });
      expect(r.length).toBeLessThanOrEqual(LIMIT.deckHtml);
      const m = JSON.parse(r) as { from: number; count: number; nextStart?: number };
      for (let i = 0; i < m.count; i++) seen.push(m.from + i);
      start = m.nextStart;
    }
    expect(seen).toEqual(Array.from({ length: 32 }, (_, i) => i)); // every slide once
    for (const name of ["export_pptx", "save_project"]) expect((await text(c, name)).length).toBeLessThanOrEqual(LIMIT.exportFile);
  });

  it("the shown schema hides the GUI's fields, and a call that passes them is still accepted", async () => {
    const { tools } = await c.listTools();
    expect(JSON.stringify(tools)).not.toMatch(/expectedRev|\$schema|9007199254740991/);
    const r = JSON.parse(await text(c, "set_slide_markdown", { index: 1, markdown: "# 題\n\n- 一点", expectedRev: 999 })) as { stale?: boolean };
    expect(r.stale).toBe(true);
    expect((await c.callTool({ name: "get_slide", arguments: { index: "x" } })).isError).toBe(true); // still validated
  });
});

/** Measured 2026-12-28 (ADR-0051) + a little room. */
const LIMIT = { toolsList: 16_550, bootstrapFirst: 8_500, useTemplate: 2_200, guide: 20_000, bootstrapOpen: 32_000, edit: 400, slideHtml: 15_000, deckHtml: 52_000, exportFile: 400 };

describe("more templates, more layouts", () => {
  const store = (n: number) => {
    const s = new MemTemplateStore();
    s.register(Array.from({ length: n }, (_, i) => ({ id: `t${i}`, name: `社内テンプレート ${i} 営業`, builtin: false, bytes: new Uint8Array() })));
    return s;
  };
  it(`list_templates stops at ${TEMPLATE_LIST_MAX}, says how many there are, and query reaches the rest`, () => {
    const all = listTemplates(store(500), false, null);
    expect(all.templates).toHaveLength(TEMPLATE_LIST_MAX);
    expect(all.total).toBe(500);
    expect(all.note).toContain("query");
    expect(listTemplates(store(500), false, null, "ート ４９９").templates.map((t) => t.id)).toEqual(["t499"]); // full-width digits too
    const none = listTemplates(store(500), false, null, "無い名前");
    expect(none.templates).toEqual([]);
    expect(none.note).toBeTruthy();
  });
  it("a list that fits is returned as before", () => {
    expect(listTemplates(store(3), false, null)).toEqual({ templates: store(3).list() });
  });
  it("a layout costs one short line, and its boxes come on request", async () => {
    const c = await connect();
    await text(c, "use_template", { id: "midnight" });
    const cap = JSON.parse(await text(c, "get_template_capabilities")) as { entries: { name: string; bodies?: string[] }[] };
    expect(cap.entries.length).toBeGreaterThan(30);
    for (const e of cap.entries) expect(JSON.stringify(e).length, e.name).toBeLessThanOrEqual(200);
    const two = cap.entries.find((e) => e.name === "Column.2Body.Equal")!;
    expect(two.bodies).toHaveLength(2);
    const one = JSON.parse(await text(c, "get_template_capabilities", { layout: two.name })) as { placeholders: unknown[]; bodyBoxes: unknown[] };
    expect(one.bodyBoxes).toHaveLength(2);
    expect(JSON.parse(await text(c, "get_template_capabilities", { layout: "無い" }))).toMatchObject({ ok: false, code: "invalid-argument" });
  });
});
