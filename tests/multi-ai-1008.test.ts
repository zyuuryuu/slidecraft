/**
 * multi-ai-1008.test.ts — ADR-0047 stage 1 over REAL loopback HTTP: several sessions of the same AI app, each on its own
 * deck, never cut each other off (#1008) and never write to a deck they did not name (#1009). The adapters are the real
 * ones (AdaptiveFront + attachHost + CredentialFile), so both the 2025-era and the 2026-07-28 AI side are covered.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { Client, InMemoryTransport, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createCollabHost, type CollabHost, type CollabHostOptions } from "../src/mcp/host";
import { AdaptiveFront } from "../src/mcp/adaptive-front";
import { attachHost } from "../src/mcp/host-attach";
import { CredentialFile } from "../src/mcp/client-credentials";
import { createSoloHostContext, openDeckDocId } from "../src/mcp/host-core";
import { createSession } from "../src/mcp/session";
import { buildServer } from "../src/mcp/server";
import type { ApprovalView } from "../src/mcp/host-approval";
import type { HostHandshake } from "../src/mcp/host-json";

const templateBase64 = readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")).toString("base64");
const APP = { name: "claude-code", version: "2.0.0" };
type Json = Record<string, unknown>;
type Call = (name: string, args?: Json) => Promise<Json>;

let dir: string;
let host: CollabHost | undefined;
const closers: Array<() => Promise<unknown>> = [];
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "slidecraft-multi-"))));
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c().catch(() => {});
  await host?.close();
  host = undefined;
  rmSync(dir, { recursive: true, force: true });
});

const start = async (o: CollabHostOptions = {}): Promise<CollabHost> => (host = await createCollabHost({ port: 0, hostJsonPath: null, approvalWaitMs: 50, seedWaitMs: 50, ...o }));
const callOf = (c: Client): Call => async (name, args = {}) => {
  const text = ((await c.callTool({ name, arguments: args })) as { content: { text: string }[] }).content[0].text;
  try {
    const v = JSON.parse(text) as Json | string;
    return typeof v === "string" ? { text: v } : v;
  } catch {
    return { text };
  }
};
const session = async (token: string, info = APP): Promise<Call> => {
  const c = new Client(info);
  await c.connect(new StreamableHTTPClientTransport(new URL(host!.url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  closers.push(() => c.close());
  return callOf(c);
};
const approvals = async (gui: Call) => (await gui("list_client_approvals")) as unknown as ApprovalView;
const allowAll = async (gui: Call): Promise<number> => {
  const { pending } = await approvals(gui);
  for (const p of pending) await gui("decide_client_approval", { requestId: p.requestId, decision: "allow" });
  return pending.length;
};

type Era = "2025" | "2026-07-28";
/** One session of an AI app: an SDK client in front of a REAL adapter. Sessions of an app share its credential file. */
async function aiSession(era: Era, info = APP): Promise<{ call: Call; attachIds: string[]; exit: () => Promise<unknown> }> {
  const hs: HostHandshake = { url: host!.url, token: host!.token, pid: 1, startedAt: "t" };
  const creds = new CredentialFile(join(dir, `${info.name}.json`));
  const solo = createSession(null);
  const ctx = createSoloHostContext(solo);
  const [soloFront, soloEnd] = InMemoryTransport.createLinkedPair();
  const [aiEnd, localEnd] = InMemoryTransport.createLinkedPair();
  const attachIds: string[] = [];
  const spy: typeof fetch = async (url, init) => {
    const r = await fetch(url, init);
    if (String(url).endsWith("/auth/apply")) attachIds.push(((await r.clone().json()) as { attachId: string }).attachId);
    return r;
  };
  const front = new AdaptiveFront({
    local: localEnd, solo: soloFront, soloDeckDocId: () => openDeckDocId(ctx.registry), listChanged: () => {}, log: () => {},
    watch: { live: async () => hs, markDead: () => {} }, attach: (h, init) => attachHost(h, init, creds, { fetchImpl: spy }),
  });
  serveStdio(() => buildServer(solo, { host: ctx, registerResources: true }), { transport: soloEnd });
  await front.start();
  const ai = era === "2025" ? new Client(info) : new Client(info, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
  await ai.connect(aiEnd);
  closers.push(() => ai.close());
  return { call: callOf(ai), attachIds, exit: () => ai.close() };
}
const newDeck = async (call: Call, title: string): Promise<string> => {
  const r = await call("new_project", { templateBase64, markdown: `# ${title}\n\n---\n\n# 2 枚目\n\n- a` });
  expect(r).toHaveProperty("docId");
  return r.docId as string;
};
/** The GUI's names of the open documents (an AI holds handles instead, ADR-0047 D2). */
const hostIds = (): string[] => host!.registry.list().map((d) => d.docId);
const revs = (): Record<string, number> => Object.fromEntries(host!.registry.list().map((d) => [d.docId, d.rev]));
const eventually = async (ok: () => Promise<boolean>): Promise<void> => {
  for (let i = 0; i < 100; i++) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("timeout");
};

describe.each(["2025", "2026-07-28"] as const)("two sessions of one AI app (AI on MCP %s)", (era) => {
  /** Session A is allowed by the human, then session B opens. */
  const two = async () => {
    await start();
    const gui = await session(host!.guiToken);
    const a = await aiSession(era);
    expect(await a.call("list_documents")).toMatchObject({ code: "authorization-pending" });
    expect(await allowAll(gui)).toBe(1);
    expect(await a.call("list_documents")).toHaveProperty("documents");
    await eventually(async () => (await approvals(gui)).grants[0].claimed === undefined); // A holds the secret now
    const b = await aiSession(era);
    return { gui, a, b };
  };

  it("both stay connected while they write to their own decks in turn; the second one needs no dialog (#1008)", async () => {
    const { gui, a, b } = await two();
    const docA = await newDeck(a.call, "案件 A");
    const docB = await newDeck(b.call, "案件 B");
    expect((await approvals(gui)).pending).toHaveLength(0);
    for (const n of [1, 2]) {
      expect(await a.call("set_slide_markdown", { index: 0, markdown: `# A ${n}`, docId: docA })).toMatchObject({ docId: docA, rev: n });
      expect(await b.call("set_slide_markdown", { index: 0, markdown: `# B ${n}`, docId: docB })).toMatchObject({ docId: docB, rev: n });
    }
    expect(host!.registry.list().map((d) => d.title)).toEqual(["A 2", "B 2"]); // #1303: by the title of now; both on the GUI's host, none left in a solo adapter
  });

  it("one exiting gives its handle back and leaves the other connected (#1008)", async () => {
    const { a, b } = await two();
    await b.call("list_documents");
    await b.exit();
    const gone = b.attachIds.at(-1)!;
    await eventually(async () => (await release(gone)).released === false);
    expect(await a.call("list_documents")).toHaveProperty("documents");
    expect(a.attachIds).toHaveLength(1); // A never had to apply again
  });

  it("[取り消し] stops both, with one dialog for the pair", async () => {
    const { gui, a, b } = await two();
    await b.call("list_documents");
    await gui("revoke_client_approval", { key: (await approvals(gui)).grants[0].key });
    expect(await a.call("list_documents")).toMatchObject({ code: "authorization-revoked" });
    expect(await b.call("list_documents")).toMatchObject({ code: "authorization-revoked" });
    expect(await a.call("list_documents")).toMatchObject({ code: "authorization-pending" });
    expect(await b.call("list_documents")).toMatchObject({ code: "authorization-pending" });
    expect(await allowAll(gui)).toBe(1);
    expect(await a.call("list_documents")).toHaveProperty("documents");
    expect(await b.call("list_documents")).toHaveProperty("documents");
  });

  it("a handle the host dropped is replaced behind the scenes: the same call succeeds, no dialog (#1008)", async () => {
    const { gui, a } = await two();
    await release(a.attachIds[0]);
    expect(await a.call("list_documents")).toHaveProperty("documents");
    expect(a.attachIds).toHaveLength(2);
    expect((await approvals(gui)).pending).toHaveLength(0);
  });

  it("the AI app exits before [許可]: the next launch is asked again, not locked out (#1007)", async () => {
    await start();
    const gui = await session(host!.guiToken);
    const first = await aiSession(era);
    await first.call("list_documents");
    const { pending } = await approvals(gui);
    // The human sees the dialog, the app exits, the human allows. (An adapter killed outright never gives its handle back.)
    const { grant } = (await gui("decide_client_approval", { requestId: pending[0].requestId, decision: "allow" })) as { grant: Json };
    await first.exit();
    const next = await aiSession(era);
    expect(await next.call("list_documents")).toMatchObject({ code: "authorization-pending" });
    expect(await allowAll(gui)).toBe(1);
    expect(await next.call("list_documents")).toHaveProperty("documents");
    expect(grant).toHaveProperty("claimed", false); // what the GUI keeps in the keychain says so too
    await eventually(async () => (await approvals(gui)).grants[0].claimed === undefined);
    const third = await aiSession(era);
    expect(await third.call("list_documents")).toHaveProperty("documents"); // from now on the secret is proven
  });
});

const post = async (path: string, body: unknown, headers: Record<string, string> = {}): Promise<Json> =>
  (await (await fetch(new URL(path, host!.url), { method: "POST", headers: { Authorization: `Bearer ${host!.token}`, "content-type": "application/json", ...headers }, body: JSON.stringify(body) })).json()) as Json;
const release = (attachId: string): Promise<Json> => post("/auth/release", { attachId });

describe("handles of one client id", () => {
  it("adapters killed without a release do not pile up: the least recently used handle goes first", async () => {
    await start({ requireClientApproval: true });
    const apply = async () => (await post("/auth/apply", { clientInfo: APP }, { "x-slidecraft-client-id": "adapter-client-0001", "x-slidecraft-client-claim": "c" })).attachId as string;
    const ids: string[] = [];
    for (let i = 0; i < 33; i++) ids.push(await apply());
    expect(await release(ids[0])).toEqual({ released: false });
    expect(await release(ids[1])).toEqual({ released: true });
    expect(await release(ids[32])).toEqual({ released: true });
  });

  it("an unknown /auth/ path is a 404, not a claim", async () => {
    await start();
    expect(await post("/auth/nope", {})).toEqual({ error: "not-found" });
  });
});

describe("a call that names no document (#1009)", () => {
  const twoDecks = async () => {
    await start({ requireClientApproval: false });
    const gui = await session(host!.guiToken);
    const { call } = await aiSession("2026-07-28");
    const a = await newDeck(call, "案件 A");
    const b = await newDeck(call, "案件 B");
    await gui("report_focus", { docId: hostIds()[0], indices: [0] }); // the human looks at A
    return { gui, call, a, b };
  };

  it.each([
    ["set_slide_markdown", { index: 0, markdown: "# 上書き" }],
    ["delete_slide", { index: 0 }],
    ["undo", {}],
    ["get_slide_markdown", { index: 0 }],
    ["save_project", {}],
    ["list_request_memos", {}],
  ])("%s without a docId is refused, says how to go on but not what is open, and changes nothing", async (name, args) => {
    const { call, a, b } = await twoDecks();
    const before = revs();
    const r = await call(name, args);
    expect(r).toMatchObject({ ok: false, code: "document-not-selected" });
    expect(JSON.stringify(r)).toContain("request_document");
    for (const s of [a, b, ...hostIds(), "案件 A", "案件 B"]) expect(JSON.stringify(r)).not.toContain(s);
    expect(revs()).toEqual(before);
  });

  it("also with one deck open: it may be another conversation's on the same connection", async () => {
    await start({ requireClientApproval: false });
    const { call } = await aiSession("2026-07-28");
    const a = await newDeck(call, "案件 A");
    expect(await call("undo")).toMatchObject({ ok: false, code: "document-not-selected" });
    expect(await call("set_slide_markdown", { index: 0, markdown: "# 案件 A 改", docId: a })).toMatchObject({ docId: a, rev: 1 });
  });

  it("the human's own calls still mean the deck they look at", async () => {
    const { gui } = await twoDecks();
    expect((await gui("get_slide_markdown", { index: 0 })).text).toContain("案件 A");
  });

  it("memos: with docId, only that deck's", async () => {
    const { gui, call, b } = await twoDecks();
    const [hostA, hostB] = hostIds();
    await gui("add_request_memo", { docId: hostA, index: 0, text: "A のメモ" });
    await gui("add_request_memo", { docId: hostB, index: 0, text: "B のメモ" });
    const r = JSON.stringify(await call("list_request_memos", { docId: b }));
    expect(r).toContain("B のメモ");
    expect(r).not.toContain("A のメモ");
  });

  it("a 2025-era HTTP session: the same rule, and no select_document that conversations on one connection could trip over", async () => {
    await twoDecks();
    const ai = await session(host!.token);
    expect(await ai("get_slide_markdown", { index: 0 })).toMatchObject({ code: "document-not-selected" });
    await expect(ai("select_document", { docId: hostIds()[1] })).rejects.toThrow(/select_document/);
  });
});
