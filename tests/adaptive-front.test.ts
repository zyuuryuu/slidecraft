/**
 * adaptive-front.test.ts — #728 (ADR-0040 D2/D3): the adapter's router, driven in memory. The AI is an SDK Client;
 * the solo side is the real solo server; "hosts" are real collab-profile servers behind fake attachments whose
 * wire can be killed. What is pinned:
 *  - the decision is made in front of each tool call and that very call is forwarded after a switch;
 *  - a solo deck is never carried over (note instead), and a lost host brings the adapter back to solo (note);
 *  - the AI hears notifications/tools/list_changed on every switch;
 *  - authorization-denied keeps the adapter solo against that host launch; -revoked drops the secret and re-applies;
 *  - the first admitted call redeems the one-time claim.
 * #908 (ADR-0045 D3): every case runs for a 2025-era AI (initialize) AND a 2026-07-28 AI (pinned, `_meta` claims) —
 * the solo side is served by serveStdio, and the fake hosts are 2026-07-28 handlers (createMcpHandler) reached
 * through the SDK's HTTP client transport with an injected fetch, exactly as attachHost builds its wire.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createMcpHandler, type McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createSession } from "../src/mcp/session";
import { buildServer } from "../src/mcp/server";
import { createSoloHostContext, openDeckDocId, DocRegistry, MemTemplateStore, type HostContext } from "../src/mcp/host-core";
import { GuardError, type GuardCode } from "../src/mcp/guard-errors";
import { AdaptiveFront, type Attachment, type FrontWire } from "../src/mcp/adaptive-front";
import type { InitParams } from "../src/mcp/host-attach";
import type { HostHandshake } from "../src/mcp/host-json";

const templateB64 = readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")).toString("base64");
const H1: HostHandshake = { url: "http://127.0.0.1:5001/mcp", token: "t1", pid: 1, startedAt: "2026-11-23T00:00:00.000Z" };
const H2: HostHandshake = { url: "http://127.0.0.1:5002/mcp", token: "t2", pid: 2, startedAt: "2026-11-23T01:00:00.000Z" };

/** A collab-AI-profile server standing in for a GUI host; `title` tells hosts apart, `gate` plays admitCall. */
function fakeHost(title: string) {
  const registry = new DocRegistry();
  registry.create(createSession(null), title, true);
  const state: { gate: GuardCode | undefined; dead: boolean } = { gate: undefined, dead: false };
  const ctx: HostContext = {
    registry,
    active: () => undefined,
    setActive: () => {},
    sharedOnly: true,
    templates: new MemTemplateStore(),
    admitCall: async () => {
      if (state.gate) throw new GuardError(`gate: ${state.gate}`, state.gate);
      return undefined;
    },
  };
  return { ctx, state };
}

type Era = "2025" | "2026-07-28";
let era: Era = "2025";

function setup(opts: { hosts?: Record<string, ReturnType<typeof fakeHost>> } = {}) {
  const hosts = opts.hosts ?? { [H1.url]: fakeHost("H1") };
  let live: HostHandshake | null = null;
  const watch = { live: vi.fn(async () => live), markDead: vi.fn((h: HostHandshake) => { if (live && live.url === h.url) live = null; }) };
  const redeemed: string[] = [];
  const forgot: string[] = [];
  const attachInits: InitParams[] = [];
  const forwardedBodies: Record<string, unknown>[] = [];
  const attach = vi.fn(async (h: HostHandshake, init: InitParams): Promise<Attachment> => {
    attachInits.push(init);
    const fh = hosts[h.url];
    if (!fh || fh.state.dead) throw new Error("connection refused");
    // A 2026-07-28 host leg (createMcpHandler, as host-modern.ts) reached over the SDK's HTTP client transport.
    const handler = createMcpHandler(() => buildServer(createSession(null), { host: fh.ctx, registerResources: false }), { legacy: "reject" });
    const doFetch = (async (url: string | URL | Request, req?: RequestInit) => {
      if (fh.state.dead) throw new Error("fetch failed: connection refused");
      if (typeof req?.body === "string") forwardedBodies.push(JSON.parse(req.body) as Record<string, unknown>);
      return handler.fetch(new Request(url, req));
    }) as typeof fetch;
    const wire: FrontWire = new StreamableHTTPClientTransport(new URL(h.url), { fetch: doFetch });
    await wire.start();
    return { host: h, wire, afterAdmitted: async () => void redeemed.push(h.url), forgetSecret: () => void forgot.push(h.url), close: () => wire.close() };
  });

  const session = createSession(null);
  const soloCtx = createSoloHostContext(session);
  const [soloFront, soloServerEnd] = InMemoryTransport.createLinkedPair();
  let pinned: McpServer | undefined;
  const [aiEnd, localEnd] = InMemoryTransport.createLinkedPair();
  const front = new AdaptiveFront({
    local: localEnd, solo: soloFront, soloDeckDocId: () => openDeckDocId(soloCtx.registry), watch, attach, log: () => {},
    listChanged: () => pinned?.sendToolListChanged(),
  });
  const ai = era === "2025" ? new Client({ name: "Claude Desktop", version: "0.9.0" }) : new Client({ name: "Claude Desktop", version: "0.9.0" }, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
  let listChanged = 0;
  ai.setNotificationHandler("notifications/tools/list_changed", async () => void listChanged++);

  const call = async (name: string, args: Record<string, unknown> = {}) =>
    JSON.parse(((await ai.callTool({ name, arguments: args })) as { content: { text: string }[] }).content[0].text) as Record<string, unknown>;
  const start = async () => {
    serveStdio(() => (pinned = buildServer(session, { host: soloCtx, registerResources: true })), { transport: soloServerEnd });
    await front.start();
    await ai.connect(aiEnd);
    // A 2026-07-28 client hears list_changed only on an open subscription (the spec's server→client channel).
    if (era !== "2025") await ai.listen({ toolsListChanged: true });
  };
  return {
    start, call, ai, front, attach, watch, attachInits, redeemed, forgot, hosts, forwardedBodies,
    setLive: (h: HostHandshake | null) => void (live = h),
    listChanged: () => listChanged,
    soloCtx,
  };
}

const titles = (r: Record<string, unknown>) => (r.documents as { title: string }[] | undefined)?.map((d) => d.title);
const flush = () => new Promise((r) => setTimeout(r, 10));

describe.each(["2025", "2026-07-28"] as const)("AI on MCP %s", (e) => {
beforeEach(() => void (era = e));

describe("no host: solo answers, unchanged (no note)", () => {
  it("a tool call goes to the solo server; nothing is attached", async () => {
    const t = setup();
    await t.start();
    const info = await t.call("get_project_info");
    expect(info).not.toHaveProperty("note");
    expect(t.attach).not.toHaveBeenCalled();
    expect(t.watch.live).toHaveBeenCalled(); // asked in front of the call
  });
});

describe("solo without a deck + a live host → that very call is forwarded", () => {
  it("attaches with the AI's remembered clientInfo, forwards, and tells the AI the tool list changed", async () => {
    const t = setup();
    await t.start();
    await t.call("get_project_info"); // solo first
    t.setLive(H1);
    const r = await t.call("list_documents"); // a collab-only tool — only the host answers it
    expect(titles(r)).toEqual(["H1"]);
    expect(t.attach).toHaveBeenCalledTimes(1);
    expect(t.attachInits[0].clientInfo).toEqual({ name: "Claude Desktop", version: "0.9.0" });
    await flush();
    expect(t.listChanged()).toBe(1);
    // the tool list the AI re-reads now comes from the host
    expect((await t.ai.listTools()).tools.map((x) => x.name)).toContain("list_documents");
  });

  it("the first admitted call redeems the one-time claim", async () => {
    const t = setup();
    await t.start();
    t.setLive(H1);
    await t.call("list_documents");
    await flush();
    expect(t.redeemed).toEqual([H1.url]);
  });
});

describe("while forwarding: one POST per request, replies in the AI's era (#908; replaces the #736 pass-through)", () => {
  it("each forwarded request is one 2026-07-28 POST naming the AI; the reply reaches the AI in its own era's shape (#908)", async () => {
    const t = setup();
    await t.start();
    t.setLive(H1);
    const raw = await t.ai.callTool({ name: "list_documents", arguments: {} });
    const body = t.forwardedBodies.find((b) => b.method === "tools/call") as { params: { _meta: Record<string, unknown> } };
    expect(body.params._meta).toMatchObject({ "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name: "Claude Desktop", version: "0.9.0" } });
    if (era === "2025") expect(raw).not.toHaveProperty("resultType"); // the shape the session leg used to send
    expect(t.forwardedBodies.map((b) => b.method)).not.toContain("server/discover"); // the AI's connection stays solo
  });

  it("the forwarding modules hold no deck state: adaptive-front.ts / host-attach.ts never import host-core or session (ADR-0033)", () => {
    for (const f of ["adaptive-front.ts", "host-attach.ts"]) {
      const src = readFileSync(resolve(__dirname, "../src/mcp", f), "utf8");
      expect(src).not.toMatch(/from ["']\.\/host-core["']/);
      expect(src).not.toMatch(/from ["']\.\/session["']/);
    }
  });
});

describe("solo with a deck + a live host → stays solo, note says how to connect", () => {
  it("note names close_document + the docId; after closing, the next call attaches", async () => {
    const t = setup();
    await t.start();
    const { docId } = (await t.call("new_project", { templateBase64: templateB64, markdown: "# A" })) as { docId: string };
    t.setLive(H1);
    const r = await t.call("get_project_info");
    expect(String(r.note)).toContain("close_document");
    expect(String(r.note)).toContain(docId);
    expect(t.attach).not.toHaveBeenCalled();
    expect(openDeckDocId(t.soloCtx.registry)).toBe(docId); // the deck is untouched

    const closed = await t.call("close_document", { docId, force: true });
    expect(closed).toMatchObject({ ok: true, closed: true });
    expect(titles(await t.call("list_documents"))).toEqual(["H1"]);
  });
});

describe("a live host that cannot be attached (never silent)", () => {
  it("the ping answered but the attach failed → solo answers this call with a note saying so", async () => {
    const t = setup();
    t.hosts[H1.url].state.dead = true; // attach refuses
    await t.start();
    t.setLive(H1);
    const r = await t.call("get_project_info");
    expect(String(r.note)).toContain("接続できませんでした");
    expect(String(r.note)).toContain("connection refused");
    expect(t.watch.markDead).toHaveBeenCalledWith(H1);
    expect(await t.call("get_project_info")).not.toHaveProperty("note"); // said once, not on every call
  });
});

describe("forward + host lost", () => {
  it("no new host → solo without a deck, the call is answered by solo with a note, list_changed again", async () => {
    const t = setup();
    await t.start();
    t.setLive(H1);
    await t.call("list_documents");
    t.hosts[H1.url].state.dead = true;
    t.setLive(null);
    const r = await t.call("get_project_info");
    expect(String(r.note)).toContain("単独");
    expect(t.watch.markDead).toHaveBeenCalledWith(H1);
    await flush();
    expect(t.listChanged()).toBe(2);
    // back in solo: no note on the next call
    expect(await t.call("get_project_info")).not.toHaveProperty("note");
  });

  it("a new host took over → re-attach and forward the call there", async () => {
    const hosts = { [H1.url]: fakeHost("H1"), [H2.url]: fakeHost("H2") };
    const t = setup({ hosts });
    await t.start();
    t.setLive(H1);
    expect(titles(await t.call("list_documents"))).toEqual(["H1"]);
    hosts[H1.url].state.dead = true;
    t.setLive(H2);
    expect(titles(await t.call("list_documents"))).toEqual(["H2"]);
    expect(t.attach).toHaveBeenCalledTimes(2);
  });
});

describe("authorization outcomes (ADR-0040 D3-3/D3-5)", () => {
  it("authorization-pending is passed through as is (the host's text asks for [許可] in the GUI)", async () => {
    const t = setup();
    t.hosts[H1.url].state.gate = "authorization-pending";
    await t.start();
    t.setLive(H1);
    expect(await t.call("list_documents")).toMatchObject({ ok: false, code: "authorization-pending" });
    expect(t.redeemed).toEqual([]); // not admitted → no claim redeemed
    t.hosts[H1.url].state.gate = undefined;
    expect(titles(await t.call("list_documents"))).toEqual(["H1"]); // still forwarding: allowed now
  });

  it("an SDK-level refusal (unknown tool / bad arguments, answered before the call gate) is not taken as admission", async () => {
    const t = setup();
    t.hosts[H1.url].state.gate = "authorization-pending";
    await t.start();
    t.setLive(H1);
    // The SDK answers these itself, before the tool's handler (so before admitCall): an isError result with plain
    // text, or a JSON-RPC error — neither proves the host admitted this client. SDK v2 answers an unknown tool with
    // the spec's JSON-RPC error -32602 (Invalid params; v1 returned an isError result instead — #514 stage 3).
    const unknown = await t.ai.callTool({ name: "no_such_tool", arguments: {} }).catch((e: unknown) => e);
    expect(unknown).toMatchObject({ code: -32602 });
    const bad = await t.ai.callTool({ name: "open_document", arguments: { docId: 42 } }).catch((e: unknown) => e);
    expect(bad).not.toHaveProperty("content.0.text", expect.stringContaining("documents"));
    await flush();
    expect(t.redeemed).toEqual([]); // the claim is redeemed only after a call the host admitted
    t.hosts[H1.url].state.gate = undefined;
    expect(titles(await t.call("list_documents"))).toEqual(["H1"]);
    await flush();
    expect(t.redeemed).toEqual([H1.url]);
  });

  it("authorization-denied → the adapter keeps working solo and does not ask that host launch again", async () => {
    const t = setup();
    t.hosts[H1.url].state.gate = "authorization-denied";
    await t.start();
    t.setLive(H1);
    const r = await t.call("list_documents");
    expect(r).toMatchObject({ ok: false, code: "authorization-denied" });
    expect(String(r.note)).toContain("単独");
    const next = await t.call("get_project_info"); // answered by solo (its usual no-deck answer), not the host
    expect(String(next.code ?? "")).not.toMatch(/^authorization-/);
    expect(next).not.toHaveProperty("note");
    expect(t.attach).toHaveBeenCalledTimes(1);
  });

  it("authorization-revoked → the secret is dropped and the adapter applies again", async () => {
    const t = setup();
    await t.start();
    t.setLive(H1);
    await t.call("list_documents");
    t.hosts[H1.url].state.gate = "authorization-revoked";
    const r = await t.call("list_documents");
    expect(r).toMatchObject({ ok: false, code: "authorization-revoked" });
    expect(String(r.note)).toContain("申し込み直しました");
    await flush();
    expect(t.forgot).toEqual([H1.url]);
    expect(t.attach).toHaveBeenCalledTimes(2);
  });
});
});
