/**
 * host-http.test.ts — the P2 collab listener over REAL loopback HTTP (no GUI). Two MCP clients
 * connect via Streamable HTTP; proves a wrong token is refused, two AI clients never see each other's
 * documents (ADR-0047 D2), and a mutation by an AI reaches the GUI — and only the GUI — as deckChanged / documentOpened.
 * (Per-connection active-doc isolation across clients needs the real mcpSessionId, which THIS test
 * has — unlike the in-memory host-server.test.ts.)
 */
import { describe, it, expect, beforeEach, afterEach, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { Client } from "@modelcontextprotocol/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createCollabHost, type CollabHost } from "../src/mcp/host";

let templateB64: string;
beforeAll(() => {
  templateB64 = readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")).toString("base64");
});

let host: CollabHost;
const clients: Client[] = [];
beforeEach(async () => {
  host = await createCollabHost({ port: 0, hostJsonPath: null, requireClientApproval: false }); // ephemeral, no handshake file
});
afterEach(async () => {
  for (const c of clients.splice(0)) {
    try { await c.close(); } catch { /* ignore */ }
  }
  await host.close();
});

async function connect(token = host.token): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(host.url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } });
  const c = new Client({ name: "test", version: "1.0.0" });
  await c.connect(transport);
  clients.push(c);
  return c;
}

type Notif = { method: string; params?: Record<string, unknown> };
async function waitFor(pred: () => boolean, ms = 3000): Promise<void> {
  const start = Date.now();
  while (!pred()) {
    if (Date.now() - start > ms) throw new Error("timeout waiting for a condition");
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe("collab host over loopback HTTP", () => {
  it("refuses a wrong bearer token (connect fails)", async () => {
    const transport = new StreamableHTTPClientTransport(new URL(host.url), { requestInit: { headers: { Authorization: "Bearer wrong" } } });
    const c = new Client({ name: "bad", version: "1.0.0" });
    await expect(c.connect(transport)).rejects.toThrow();
  });

  const newDoc = async (c: Client): Promise<string> => {
    const made = (await c.callTool({ name: "new_project", arguments: { templateBase64: templateB64, markdown: "# A\n\n---\n\n# B\n\n- x" } })) as unknown as { content: { text: string }[] };
    return (JSON.parse(made.content[0].text) as { docId: string }).docId;
  };

  it("one registry, seen by the GUI; another AI client learns nothing of it, not even from the docId", async () => {
    const a = await connect();
    const b = await connect();
    const docId = await newDoc(a);
    const documentsOf = async (c: Client) => (await c.callTool({ name: "list_documents" })) as unknown as { content: { text: string }[] };
    const seen = JSON.parse((await documentsOf(await connect(host.guiToken))).content[0].text) as { documents: { docId: string }[] };
    expect(seen.documents.map((d) => d.docId)).toEqual(host.registry.list().map((d) => d.docId));
    expect((JSON.parse((await documentsOf(b)).content[0].text) as { documents: unknown[] }).documents).toEqual([]);
    const stolen = (await b.callTool({ name: "get_deck", arguments: { docId } })) as unknown as { content: { text: string }[] };
    expect(JSON.parse(stolen.content[0].text)).toMatchObject({ ok: false, code: "document-not-shared" });
  });

  it("a mutation by an AI reaches the GUI over its SSE leg as documentOpened + deckChanged, and no other AI", async () => {
    const gui = await connect(host.guiToken);
    const other = await connect();
    const got: Notif[] = [];
    const leaked: Notif[] = [];
    gui.fallbackNotificationHandler = async (n) => { got.push(n as Notif); };
    other.fallbackNotificationHandler = async (n) => { leaked.push(n as Notif); };
    await new Promise((r) => setTimeout(r, 100)); // let the standalone GET SSE streams establish

    const a = await connect();
    const docId = await newDoc(a);
    await waitFor(() => got.some((n) => n.method === "notifications/slidecraft/documentOpened"));

    await a.callTool({ name: "set_slide_markdown", arguments: { docId, index: 0, markdown: "# 差替\n\n- z" } });
    await waitFor(() => got.some((n) => n.method === "notifications/slidecraft/deckChanged"));

    const changed = got.find((n) => n.method === "notifications/slidecraft/deckChanged");
    expect(changed?.params?.rev).toBe(1); // first commit on the minted doc
    expect(JSON.stringify(got)).not.toContain(docId); // the AI's handle never travels in an event
    await new Promise((r) => setTimeout(r, 100));
    expect(leaked).toEqual([]);
  });
});
