/**
 * host-modern-http.test.ts — #907 (ADR-0045 D1/D2): the collab host's MCP 2026-07-28 ("modern") leg for AI
 * clients, over REAL loopback HTTP. Modern requests carry no session, so approval is keyed on an attach handle
 * (`POST /auth/apply` → `attachId`, then `x-slidecraft-attach` on every request) instead of the mcp-session-id.
 *
 * R8: the approval OUTCOMES are one table run through BOTH dialects — the 2025-era adapter (application headers
 * on `initialize`, a session) and the modern adapter (`/auth/apply`, an attach handle). The approval book is the
 * same object, so the two must agree row for row.
 */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { Client } from "@modelcontextprotocol/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createCollabHost, type CollabHost, type CollabHostOptions } from "../src/mcp/host";
import { hostDocId } from "./helpers/shared-docs";
import { proofFor, type ApprovalView } from "../src/mcp/host-approval";

let host: CollabHost | undefined;
const clients: Client[] = [];
afterEach(async () => {
  for (const c of clients.splice(0)) { try { await c.close(); } catch { /* ignore */ } }
  await host?.close();
  host = undefined;
});

const CID = "adapter-client-0001";
const CD = { name: "Claude Desktop", version: "0.9.0" };
type Call = (name: string, args?: Record<string, unknown>) => Promise<Record<string, unknown>>;

const start = async (o: CollabHostOptions = {}): Promise<CollabHost> => (host = await createCollabHost({ port: 0, hostJsonPath: null, approvalWaitMs: 50, seedWaitMs: 50, ...o }));
const parse = (r: unknown): Record<string, unknown> => JSON.parse((r as { content: { text: string }[] }).content[0].text) as Record<string, unknown>;

/** A 2025-era session client (GUI, or the old adapter with its application headers on `initialize`). */
const legacy = async (token: string, info = CD, headers: Record<string, string> = {}): Promise<Client> => {
  const c = new Client(info);
  await c.connect(new StreamableHTTPClientTransport(new URL(host!.url), { requestInit: { headers: { Authorization: `Bearer ${token}`, ...headers } } }));
  clients.push(c);
  return c;
};
/** A 2026-07-28 client, pinned (no fallback): every request rides its own POST, no session. */
const modern = async (headers: Record<string, string> = {}, info = CD, token = host!.token): Promise<Client> => {
  const c = new Client(info, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
  await c.connect(new StreamableHTTPClientTransport(new URL(host!.url), { requestInit: { headers: { Authorization: `Bearer ${token}`, ...headers } } }));
  clients.push(c);
  return c;
};
const callOf = (c: Client): Call => async (name, args = {}) => parse(await c.callTool({ name, arguments: args }));
const post = (path: string, body: unknown, headers: Record<string, string> = {}, token = host!.token): Promise<Response> =>
  fetch(new URL(path, host!.url), { method: "POST", headers: { Authorization: `Bearer ${token}`, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const apply = async (headers: Record<string, string>, info = CD): Promise<string> => {
  const r = await post("/auth/apply", { clientInfo: info }, headers);
  expect(r.status).toBe(200);
  return ((await r.json()) as { attachId: string }).attachId;
};
const nonce = async (): Promise<string> => ((await (await post("/auth/nonce", {})).json()) as { nonce: string }).nonce;
const approvals = async (gui: Call) => (await gui("list_client_approvals")) as unknown as ApprovalView & { aiActive: boolean };

/** The two ways an adapter reaches the host. Each returns the AI's call function. */
const DIALECTS: Record<string, (headers: Record<string, string>) => Promise<Call>> = {
  "2025 (initialize + session)": async (h) => callOf(await legacy(host!.token, CD, { "x-slidecraft-client-id": CID, ...h })),
  "2026-07-28 (apply + attach handle)": async (h) => callOf(await modern({ "x-slidecraft-attach": await apply({ "x-slidecraft-client-id": CID, ...h }) })),
};

describe.each(Object.entries(DIALECTS))("approval outcomes agree across dialects — %s", (_name, connectAdapter) => {
  it("apply with a claim → pending; [許可] → the call passes and the claim redeems the secret once", async () => {
    await start();
    const gui = callOf(await legacy(host!.guiToken));
    const ai = await connectAdapter({ "x-slidecraft-client-claim": "one-time-claim" });
    expect(await ai("list_documents")).toMatchObject({ ok: false, code: "authorization-pending" });
    const [req] = (await approvals(gui)).pending;
    expect(req).toMatchObject({ kind: "adapter", name: CD.name, version: CD.version, fingerprint: CID.slice(0, 8) });
    const decided = (await gui("decide_client_approval", { requestId: req.requestId, decision: "allow" })) as { grant: { secret: string } };
    expect(await ai("list_documents")).toHaveProperty("documents");
    const r = await post("/auth/claim", { clientId: CID, claim: "one-time-claim" });
    expect(((await r.json()) as { secret: string }).secret).toBe(decided.grant.secret);
  });

  it("[拒否] → authorization-denied", async () => {
    await start();
    const gui = callOf(await legacy(host!.guiToken));
    const ai = await connectAdapter({ "x-slidecraft-client-claim": "c1" });
    await gui("decide_client_approval", { requestId: (await approvals(gui)).pending[0].requestId, decision: "deny" });
    expect(await ai("list_documents")).toMatchObject({ ok: false, code: "authorization-denied" });
  });

  it("[取り消し] → the next call is authorization-revoked", async () => {
    await start();
    const gui = callOf(await legacy(host!.guiToken));
    const ai = await connectAdapter({ "x-slidecraft-client-claim": "c1" });
    await gui("decide_client_approval", { requestId: (await approvals(gui)).pending[0].requestId, decision: "allow" });
    expect(await ai("list_documents")).toHaveProperty("documents");
    const [g] = (await approvals(gui)).grants;
    await gui("revoke_client_approval", { key: g.key });
    expect(await ai("list_documents")).toMatchObject({ ok: false, code: "authorization-revoked" });
  });

  it("a kept secret proven over a nonce is approved without a dialog", async () => {
    await start();
    const gui = callOf(await legacy(host!.guiToken));
    await gui("load_client_grants", { grants: [{ ...CD, clientId: CID, secret: "kept-in-keychain" }] });
    const n = await nonce();
    const ai = await connectAdapter({ "x-slidecraft-client-nonce": n, "x-slidecraft-client-proof": proofFor("kept-in-keychain", n, CID, CD) });
    expect(await ai("list_documents")).toHaveProperty("documents");
    expect((await approvals(gui)).pending).toHaveLength(0);
  });

  it("a wrong proof for an allowed pair is denied (proof-failed) — no dialog", async () => {
    await start();
    const gui = callOf(await legacy(host!.guiToken));
    await gui("load_client_grants", { grants: [{ ...CD, clientId: CID, secret: "kept-in-keychain" }] });
    const n = await nonce();
    const ai = await connectAdapter({ "x-slidecraft-client-nonce": n, "x-slidecraft-client-proof": proofFor("guessed", n, CID, CD) });
    const res = await ai("list_documents");
    expect(res).toMatchObject({ ok: false, code: "authorization-denied" });
    expect(JSON.stringify(res)).toContain("proof-failed");
    expect((await approvals(gui)).pending).toHaveLength(0);
  });
});

describe("the attach handle (ADR-0045 D1)", () => {
  it("a modern AI call without an attach handle is refused, never silently served", async () => {
    await start();
    const ai = callOf(await modern());
    const res = await ai("list_documents");
    expect(res).toMatchObject({ ok: false, code: "authorization-denied" });
    expect(String(res.message ?? res.error ?? JSON.stringify(res))).toContain("slidecraft-mcp");
  });

  it("an unknown attach handle is refused as expired — the adapter applies again (#1008)", async () => {
    await start();
    const ai = callOf(await modern({ "x-slidecraft-attach": "not-issued-by-this-host" }));
    expect(await ai("list_documents")).toMatchObject({ ok: false, code: "authorization-expired" });
  });

  it("applications from the same client id live side by side, with one dialog (#1008, ADR-0047 D1)", async () => {
    await start();
    const gui = callOf(await legacy(host!.guiToken));
    const old = await apply({ "x-slidecraft-client-id": CID, "x-slidecraft-client-claim": "c1" });
    const fresh = await apply({ "x-slidecraft-client-id": CID, "x-slidecraft-client-claim": "c2" });
    expect(fresh).not.toBe(old);
    expect((await approvals(gui)).pending).toHaveLength(1);
    expect(await callOf(await modern({ "x-slidecraft-attach": old }))("list_documents")).toMatchObject({ ok: false, code: "authorization-pending" });
    expect(await callOf(await modern({ "x-slidecraft-attach": fresh }))("list_documents")).toMatchObject({ ok: false, code: "authorization-pending" });
  });

  it("/auth/apply needs the shared token and a well-formed client id", async () => {
    await start();
    expect((await post("/auth/apply", { clientInfo: CD }, { "x-slidecraft-client-id": CID }, "wrong-token")).status).toBe(401);
    expect((await post("/auth/apply", { clientInfo: CD }, { "x-slidecraft-client-id": "bad id" })).status).toBe(400);
    expect((await post("/auth/apply", { clientInfo: CD })).status).toBe(400); // no client id: not an adapter
  });

  it("a modern request with the wrong bearer is refused at the door (401)", async () => {
    await start();
    await expect(modern({}, CD, "wrong-token")).rejects.toThrow();
  });
});

describe("the modern collab-ai surface (ADR-0038 D1 / ADR-0045 D2)", () => {
  const allowedModern = async (): Promise<{ ai: Call; client: Client; gui: Call }> => {
    await start({ requireClientApproval: false });
    const gui = callOf(await legacy(host!.guiToken));
    const client = await modern({ "x-slidecraft-attach": await apply({ "x-slidecraft-client-id": CID, "x-slidecraft-client-claim": "c1" }) });
    return { ai: callOf(client), client, gui };
  };
  const templateBase64 = readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")).toString("base64");
  /** A shared doc opened by the AI itself (new_project over the modern leg) — its docId. */
  const newDoc = async (ai: Call, title: string): Promise<string> => {
    const r = await ai("new_project", { templateBase64, markdown: `# ${title}\n\n---\n\n# 2 枚目\n\n- a` });
    expect(r).toHaveProperty("docId");
    return r.docId as string;
  };

  it("lists the collab-ai tools except select_document (no per-connection state)", async () => {
    const { client } = await allowedModern();
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toContain("list_documents");
    expect(names).toContain("get_user_focus");
    expect(names).not.toContain("select_document");
    expect(names).not.toContain("list_client_approvals"); // GUI-only stays GUI-only
  });

  it("an omitted docId never resolves to the doc the human is looking at: refused with two open (#1009, ADR-0047 D2)", async () => {
    const { ai, gui } = await allowedModern();
    const a = await newDoc(ai, "案件 A");
    const b = await newDoc(ai, "案件 B");
    const [hostA, hostB] = host!.registry.list().map((d) => d.docId);
    await gui("report_focus", { docId: hostA, indices: [0] });
    expect(await ai("get_slide_markdown", { index: 0 })).toMatchObject({ ok: false, code: "document-not-selected" });
    await gui("report_focus", { docId: hostB, indices: [0] });
    expect(await ai("get_slide_markdown", { index: 0 })).toMatchObject({ ok: false, code: "document-not-selected" });
    expect(await ai("get_slide_markdown", { index: 0, docId: a })).toContain("案件 A");
    expect(await ai("get_slide_markdown", { index: 0, docId: b })).toContain("案件 B");
  });

  it("get_user_focus: only for a document the AI holds; what else the human looks at stays unsaid", async () => {
    const { ai, gui } = await allowedModern();
    await gui("new_project", { templateBase64, markdown: "# 非公開" });
    const priv = hostDocId(host!);
    const mine = await newDoc(ai, "共有");
    await gui("report_focus", { docId: priv, indices: [0] });
    for (const r of [await ai("get_user_focus"), await ai("get_user_focus", { docId: mine }), await ai("get_user_focus", { docId: priv })]) {
      expect(JSON.stringify(r)).not.toContain("非公開");
      expect(r).not.toHaveProperty("focus.docId");
    }
    await gui("report_focus", { docId: hostDocId(host!), indices: [1] });
    expect(await ai("get_user_focus", { docId: mine })).toMatchObject({ focus: { docId: mine, indices: [1] } });
  });

  it("a deck change made over the modern leg reaches the GUI session as deckChanged (origin ai)", async () => {
    await start({ requireClientApproval: false });
    const seen: unknown[] = [];
    const guiClient = await legacy(host!.guiToken);
    guiClient.fallbackNotificationHandler = async (n) => void seen.push(n);
    const ai = callOf(await modern({ "x-slidecraft-attach": await apply({ "x-slidecraft-client-id": CID, "x-slidecraft-client-claim": "c1" }) }));
    const docId = await newDoc(ai, "共有");
    expect(await ai("set_slide_markdown", { index: 1, markdown: "# 2 枚目\n\n- 書き換え", docId })).not.toHaveProperty("ok", false);
    const changed = () => seen.some((n) => (n as { method?: string }).method === "notifications/slidecraft/deckChanged");
    for (let i = 0; i < 50 && !changed(); i++) await new Promise((r) => setTimeout(r, 20));
    expect(seen).toContainEqual(expect.objectContaining({ method: "notifications/slidecraft/deckChanged", params: expect.objectContaining({ docId: hostDocId(host!), origin: "ai" }) }));
  });
});
