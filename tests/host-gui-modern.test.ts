/**
 * host-gui-modern.test.ts — #909 (ADR-0045 D4): the GUI on the host's 2026-07-28 endpoint (`/gui`), its events as
 * resource updates on a `subscriptions/listen` stream, and the one default doc ("front doc") on every path.
 *
 * The event CONTENT is pinned by the existing collab-* tests, which run through CollabClient unchanged and so now
 * take this path; here: the endpoint's boundaries, the wire shape, and the default-doc rule (design doc §6).
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createCollabHost, type CollabHost } from "../src/mcp/host";
import { CollabClient, type DeckChangedEvent } from "../src/ipc/collab-client";
import { hostDocId, shareWithAi } from "./helpers/shared-docs";
import { GUI_PATH, GUI_RESOURCES, GUI_SUBSCRIPTIONS, guiUpdateOf, readGuiUpdate } from "../src/mcp/gui-events";

const MODERN = { versionNegotiation: { mode: { pin: "2026-07-28" as const } } };
let templateB64: string;
beforeAll(() => {
  templateB64 = readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")).toString("base64");
});

let host: CollabHost;
const closers: (() => Promise<void>)[] = [];
beforeEach(async () => {
  host = await createCollabHost({ port: 0, hostJsonPath: null, requireClientApproval: false });
});
afterEach(async () => {
  for (const c of closers.splice(0)) await c().catch(() => {});
  await host.close();
});

const guiUrl = (): URL => new URL(GUI_PATH, host.url);
async function raw(url: URL, token: string, modern = true): Promise<Client> {
  const c = new Client({ name: "vitest-909", version: "0" }, modern ? MODERN : undefined);
  await c.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  closers.push(() => c.close());
  return c;
}
async function gui(events: ConstructorParameters<typeof CollabClient>[0]["events"] = {}): Promise<CollabClient> {
  const c = new CollabClient({ url: host.url, token: host.guiToken, events });
  await c.connect();
  closers.push(() => c.close());
  return c;
}
async function waitFor(pred: () => boolean, ms = 3000): Promise<void> {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 20));
  }
}
const text = (r: unknown): string => ((r as { content: { text?: string }[] }).content[0]?.text ?? "");

describe("gui-events — one encoding, decoded back unchanged", () => {
  it("round-trips every event onto its fixed resource; foreign updates are ignored", () => {
    const p = { docId: "d1", rev: 3, origin: "ai", changedIndices: [0] };
    const u = guiUpdateOf("deckChanged", p);
    expect(u.uri).toBe(GUI_RESOURCES.decks);
    expect(readGuiUpdate({ uri: u.uri, ...u.params })).toEqual({ event: "deckChanged", payload: p });
    expect(guiUpdateOf("documentClosed", { docId: "d1" }).uri).toBe(GUI_RESOURCES.documents);
    expect(guiUpdateOf("aiActive", { seedRequested: true }).uri).toBe(GUI_RESOURCES.approvals);
    expect(readGuiUpdate({ uri: "deck://x" })).toBeNull();
    expect(readGuiUpdate({ _meta: { "io.slidecraft/event": "nope", "io.slidecraft/params": {} } })).toBeNull();
  });
});

describe("/gui — the GUI's 2026-07-28 endpoint", () => {
  it("the shared (AI) token is refused there; the GUI token is refused on the AI's 2026-07-28 leg", async () => {
    await expect(raw(guiUrl(), host.token).then((c) => c.listTools())).rejects.toThrow(/403|Forbidden|GUI/i);
    await expect(raw(new URL(host.url), host.guiToken).then((c) => c.listTools())).rejects.toThrow(/403|Forbidden|session/i);
  });

  it("the GUI surface: GUI-only tools, no select_document (nothing per connection to select)", async () => {
    const names = (await (await raw(guiUrl(), host.guiToken)).listTools()).tools.map((t) => t.name);
    expect(names).toContain("decide_client_approval");
    expect(names).toContain("list_documents");
    expect(names).not.toContain("select_document");
  });

  it("events arrive as resources/updated on the listen stream, payload under _meta (the same object the session path sends)", async () => {
    const c = await raw(guiUrl(), host.guiToken);
    const got: unknown[] = [];
    c.setNotificationHandler("notifications/resources/updated", (n) => void got.push(n.params));
    const sub = await c.listen({ resourceSubscriptions: [...GUI_SUBSCRIPTIONS] });
    expect(sub.honoredFilter.resourceSubscriptions).toEqual([...GUI_SUBSCRIPTIONS]);
    const made = JSON.parse(text(await c.callTool({ name: "new_project", arguments: { templateBase64: templateB64, markdown: "# A\n\n---\n\n# B" } }))) as { docId: string };
    await c.callTool({ name: "set_slide_markdown", arguments: { docId: made.docId, index: 0, markdown: "# 差替" } });
    await waitFor(() => got.some((p) => readGuiUpdate(p)?.event === "deckChanged"));
    const opened = got.map(readGuiUpdate).find((e) => e?.event === "documentOpened");
    expect(opened?.payload).toMatchObject({ docId: made.docId, slideCount: 2 });
    const changed = got.find((p) => readGuiUpdate(p)?.event === "deckChanged") as { uri: string };
    expect(changed.uri).toBe(GUI_RESOURCES.decks);
    expect(readGuiUpdate(changed)?.payload).toMatchObject({ docId: made.docId, rev: 1, origin: "gui", changedIndices: [0] });
  });

  it("the AI's 2026-07-28 leg cannot listen to the host's resources (a separate bus — ADR-0038 D3)", async () => {
    const ai = await raw(new URL(host.url), host.token);
    const got: unknown[] = [];
    ai.setNotificationHandler("notifications/resources/updated", (n) => void got.push(n.params));
    const sub = await ai.listen({ resourceSubscriptions: [...GUI_SUBSCRIPTIONS] }).catch(() => null);
    expect(sub?.honoredFilter.resourceSubscriptions ?? []).toEqual([]);
    const opened: string[] = [];
    await gui({ onDocumentOpened: (e) => opened.push(e.docId) });
    await ai.callTool({ name: "new_project", arguments: { templateBase64: templateB64, markdown: "# A" } });
    await waitFor(() => opened.length > 0);
    await new Promise((r) => setTimeout(r, 100));
    expect(got).toEqual([]);
  });

  it("CollabClient (the GUI) gets AI-made changes through its subscription", async () => {
    const changed: DeckChangedEvent[] = [];
    await gui({ onDeckChanged: (e) => changed.push(e) });
    const ai = await raw(new URL(host.url), host.token, false);
    const made = JSON.parse(text(await ai.callTool({ name: "new_project", arguments: { templateBase64: templateB64, markdown: "# A\n\n---\n\n# B" } }))) as { docId: string };
    await ai.callTool({ name: "set_slide_markdown", arguments: { docId: made.docId, index: 1, markdown: "# 二" } });
    await waitFor(() => changed.length > 0);
    expect(changed[0]).toMatchObject({ docId: hostDocId(host), rev: 1, origin: "ai", changedIndices: [1] });
  });
});

describe("CollabClient — a dropped event stream is re-opened", () => {
  it("after the listen stream breaks, it listens again, says onResync, and later events still arrive", async () => {
    let breakIt: (() => void) | undefined;
    const fetchSpy: typeof fetch = async (input, init) => {
      const res = await fetch(input, init);
      const isListen = typeof init?.body === "string" && init.body.includes('"subscriptions/listen"');
      if (!isListen || breakIt || !res.body) return res;
      // The first listen stream: pass it through, but let the test cut it like a lost connection.
      const reader = res.body.getReader();
      const body = new ReadableStream<Uint8Array>({
        start(ctl) { breakIt = () => { ctl.error(new Error("connection lost")); void reader.cancel().catch(() => {}); }; },
        async pull(ctl) { const r = await reader.read(); if (r.done) ctl.close(); else ctl.enqueue(r.value); },
      });
      return new Response(body, { status: res.status, headers: res.headers });
    };
    const opened: string[] = [];
    let resynced = 0;
    const c = new CollabClient({ url: host.url, token: host.guiToken, fetch: fetchSpy, events: { onDocumentOpened: (e) => opened.push(e.docId), onResync: () => resynced++ } });
    await c.connect();
    closers.push(() => c.close());
    breakIt!();
    await waitFor(() => resynced === 1, 5000);
    const made = await c.callTool<{ docId: string }>("new_project", { templateBase64: templateB64, markdown: "# A" });
    await waitFor(() => opened.includes(made.docId));
  });
});

describe("the default doc when docId is omitted — one rule on every path (design §6)", () => {
  async function twoDocs(): Promise<{ g: CollabClient; a: string; b: string }> {
    const g = await gui();
    const a = (await g.callTool<{ docId: string }>("new_project", { templateBase64: templateB64, markdown: "# 文書A" })).docId;
    const b = (await g.callTool<{ docId: string }>("new_project", { templateBase64: templateB64, markdown: "# 文書B" })).docId;
    return { g, a, b };
  }

  it("the GUI's own call without docId goes to the doc the human is looking at", async () => {
    const { g, a, b } = await twoDocs();
    await g.callTool("report_focus", { docId: a, indices: [0] });
    expect(await g.callTool<string>("get_slide_markdown", { index: 0 })).toContain("文書A");
    await g.callTool("report_focus", { docId: b, indices: [0] });
    expect(await g.callTool<string>("get_slide_markdown", { index: 0 })).toContain("文書B");
  });

  it("an AI always names its document: an omitted docId is refused, even with only one shared, and says nothing about the open ones (#1009, ADR-0047 D2)", async () => {
    const { g, a, b } = await twoDocs();
    await g.callTool("report_focus", { docId: b, indices: [0] });
    const c = new CollabClient({ url: host.url, token: host.token, as: "direct-ai" });
    await c.connect();
    closers.push(() => c.close());
    const mine = await shareWithAi(g, c, a);
    const r = await c.callTool("get_slide_markdown", { index: 0 });
    expect(r).toMatchObject({ ok: false, code: "document-not-selected" });
    for (const secret of [a, b, mine, "文書A", "文書B"]) expect(JSON.stringify(r)).not.toContain(secret);
    expect(await c.callTool<string>("get_slide_markdown", { index: 0, docId: mine })).toContain("文書A");
    // The GUI's front doc did not move.
    expect(await g.callTool<string>("get_slide_markdown", { index: 0 })).toContain("文書B");
  });
});
