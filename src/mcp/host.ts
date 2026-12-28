/**
 * host.ts — the P2 collaboration LISTENER. The GUI launches this; the upstream AI AND the webview
 * connect IN as equal MCP clients (Streamable HTTP over loopback). ONE shared DocRegistry is the
 * truth; each connection is its own {McpServer, transport} pair (the SDK binds one server per
 * transport), and a deck mutation FANS OUT deckChanged to every connected client. The bearer token
 * is the trust boundary (host-security); the URL+token are published in host.json for discovery. The
 * GUI holds a SEPARATE per-launch GUI token (#730) that only travels on the READY line — that token,
 * not a self-declared header, is what makes a connection the GUI.
 * #727 (ADR-0040 D1/D3): the host is ALWAYS ON while the GUI runs, so the shared token only lets an AI client
 * APPLY (at `initialize`, keyed by clientInfo + client id); its tool calls pass the ONE call gate (admitCall →
 * tool-profiles) only after the human allowed it in the GUI (host-approval.ts), and an allowed AI's first call
 * waits for the GUI's deck seed (host-seed.ts). Loopback only (host-options.ts).
 * #907 (ADR-0045 D1/D2): a POST carrying the MCP 2026-07-28 per-request claim (no session) is served by the modern
 * leg (host-modern.ts) with a fresh collab-ai-modern server per request. Its approval key is the attach handle an
 * adapter got from POST /auth/apply (not a session id — there is none); its default doc is the front doc.
 *
 * Node-only (http, crypto). NOT used by the stdio baseline (cli.ts), which stays listener-less.
 */
import { createServer, type IncomingMessage, type Server } from "http";
import { randomBytes, randomUUID } from "crypto";
import type { AddressInfo } from "net";
import { McpServer, isInitializeRequest } from "@modelcontextprotocol/server";
import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import { ApprovalBook, clientInfoOf, type ApplyVia, type ApprovalPort, type ClientInfo, type ConnStatus, type DenyReason } from "./host-approval";
import { SeedGate } from "./host-seed";
import { resolveBindHost } from "./host-options";
import { GuardError } from "./guard-errors";
import { createSession } from "./session";
import { buildServer } from "./server";
import { DocRegistry, MemTemplateStore, deckChangedPayload, type DocEntry, type HostContext } from "./host-core";
import { HostSharing } from "./host-sharing";
import { permissionOf, realEntryOf } from "./entry-mask";
import { noteCommitted } from "./slide-views";
import { FocusStore, frontDocOf } from "./host-focus";
import { AiConnections } from "./host-connections";
import { createGuiLeg, createModernLeg } from "./host-modern";
import { GUI_PATH, type GuiEvent } from "./gui-events";
import { MemoStore } from "./host-memos";
import { ChangeLog } from "./host-changes";
import { mintToken, admitRequest, TAURI_WEBVIEW_ORIGINS, DEV_BROWSER_ORIGINS, type SecurityConfig, type ClientRole } from "./host-security";
import { writeHostJson, clearHostJson, type HostHandshake } from "./host-json";
import { createFileMetricsRecorder } from "./metrics-sink";

const NOTIFY = "notifications/slidecraft/";

export interface CollabHostOptions {
  /** loopback port; 0 = ephemeral (the Tauri host passes 0 → no port conflicts / no stale-sidecar
   *  clashes). Default 5174 is the legacy/standalone default. (The webview reaches the host via Rust
   *  plugin-http, so the CSP does not gate this port — the bearer token is the boundary.) */
  port?: number;
  /** bind address: 127.0.0.1 only — anything else is refused (#727, host-options.resolveBindHost). */
  host?: string;
  /** #727: AI tool calls need the human's [許可] (default true — the production sidecar never turns it off).
   *  false = token-only admission as before ADR-0040, for tests about OTHER host features. */
  requireClientApproval?: boolean;
  /** #727: how long a pending AI call waits for the human before `authorization-pending` (default 30 s). */
  approvalWaitMs?: number;
  /** #727: how long an allowed AI call waits for the GUI's deck seed before `host-not-ready` (default 10 s). */
  seedWaitMs?: number;
  /** #1008: how long one request_document call waits for the human before `document-request-pending` (default 30 s). */
  requestWaitMs?: number;
  /** where to publish the handshake; null = don't write (tests). */
  hostJsonPath?: string | null;
  /** #512: local JSONL call log for every connection (collab-gui and collab-ai); null/absent = OFF. */
  metricsPath?: string | null;
  /** ADR-0051: where an AI's exports are written (host-main.ts passes the user's SlideCraft folder). */
  outputDir?: () => string;
}

export interface CollabHost {
  url: string;
  port: number;
  token: string;
  /** #730: the GUI-only bearer. Goes on the READY line ONLY — never host.json / logs / argv. */
  guiToken: string;
  registry: DocRegistry;
  close(): Promise<void>;
}

interface Conn {
  server: McpServer;
  transport: NodeStreamableHTTPServerTransport;
  /** the role the session was opened with; every later request on it must present the same bearer kind (#730) */
  role: ClientRole;
}

export async function createCollabHost(opts: CollabHostOptions = {}): Promise<CollabHost> {
  const bindHost = resolveBindHost(opts.host);
  const requireApproval = opts.requireClientApproval ?? true;
  const approvalWaitMs = opts.approvalWaitMs ?? 30_000;
  const seedWaitMs = opts.seedWaitMs ?? 10_000;
  const token = mintToken();
  const guiToken = mintToken(); // #730: independent of `token`; never written to host.json
  const sec: SecurityConfig = {
    token,
    guiToken,
    // ONE source of truth (host-security) shared with the origin-policy test — never hand-patch
    // per-OS origins here again. The token is the boundary; this list is the browser-rebinding belt.
    allowedOrigins: new Set([...TAURI_WEBVIEW_ORIGINS, ...DEV_BROWSER_ORIGINS]),
    allowedHosts: new Set(["127.0.0.1", "localhost"]),
  };

  const registry = new DocRegistry();
  // ONE recorder shared by all connections (one append stream; each line carries its profile).
  const metrics = opts.metricsPath ? createFileMetricsRecorder(opts.metricsPath) : undefined;
  // ONE template store shared across connections: the gui-role client uploads the master registry
  // (register_templates), AI-role clients read it (list_templates / use_template). S2 増分2.
  const templates = new MemTemplateStore();
  // #847 (ADR-0042 D3): ONE selection store — the GUI connection reports into it, AI connections read it.
  const focus = new FocusStore();
  // #862: ONE request-memo store — the GUI adds memos, AI connections list/resolve them; re-anchored on every deck change below.
  const memos = new MemoStore();
  // ADR-0042 D4: ONE change log — every committed deck change is recorded (AI ones are listed, human ones split batches).
  const changes = new ChangeLog();
  const conns = new Map<string, Conn>(); // mcpSessionId → connection
  const activeByConn = new Map<string, string>(); // mcpSessionId → active docId
  // #907 (ADR-0045 D1) / #1008 (ADR-0047 D1): attach handles of the modern leg — the approval key there. The sessions of
  // one AI app share a client id and live side by side, each on its own handle.
  const ais = new AiConnections();

  // #909: an event goes out ONCE as one payload — to the GUI's 2025-era session as `notifications/slidecraft/*`, and to its
  // 2026-07-28 subscriptions as a host resource update (gui-events.ts; the GUI leg is built below). ONLY to the GUI: an
  // event names a document by its real docId and title, which no AI may learn (ADR-0047 D2).
  const toGuiLeg = (method: GuiEvent, params: Record<string, unknown>): void => guiLeg.publish(method, params);
  const sidOf = (extra: unknown): string | undefined => (extra as { sessionId?: string } | undefined)?.sessionId;
  const broadcastGui = (method: GuiEvent, params: Record<string, unknown>): void => {
    for (const c of conns.values()) if (c.role === "gui") void c.server.server.notification({ method: `${NOTIFY}${method}`, params }).catch(() => {});
    toGuiLeg(method, params);
  };
  // #727: approval + seed state, and #1008 the documents each app may use, live here (one per launch).
  const approvalsChanged = (): void => broadcastGui("clientApprovalsChanged", { pending: book.view().pending.length });
  const book: ApprovalBook = new ApprovalBook({ onChange: approvalsChanged, onGrantGone: (key) => sharing.dropApp(key) });
  const sharing: HostSharing = new HostSharing({ registry, book: () => book, waitMs: opts.requestWaitMs ?? 30_000, onChange: approvalsChanged });
  const seed = new SeedGate((seedRequested) => broadcastGui("aiActive", { seedRequested }));
  const approvals: ApprovalPort = {
    view: () => ({ ...book.view(), aiActive: seed.aiActive }),
    decide: (id, d) => book.decide(id, d),
    loadGrants: (g) => book.loadGrants(g),
    revoke: (k) => book.revoke(k),
    reportSeed: (st, err) => seed.report(st, err),
  };
  // The ONE approval decision for a call (R8): every AI tool call reaches it through tool-profiles' gate.
  // The key is the session id (2025 era) or the attach handle (modern leg, #907) — the book does not care which.
  const admitCallBy = (keyOf: (extra: unknown) => string | undefined, modern: boolean) => async (extra: unknown): Promise<string | undefined> => {
    if (requireApproval) {
      const key = keyOf(extra);
      if (modern && !key) throw NO_ATTACH;
      if (modern && key && !ais.touch(key)) throw EXPIRED;
      let st: ConnStatus | undefined = key ? book.status(key) : undefined;
      if (st === "pending" && key) st = await book.waitSettled(key, approvalWaitMs);
      if (st !== "approved") throw refusal(st, key ? book.deniedReason(key) : undefined);
    }
    return seed.admit(seedWaitMs);
  };
  const admitCall = admitCallBy(sidOf, false);

  // A HostContext per connection. The GUI works on the registry itself; an AI on a PermittedRegistry, which knows only the
  // documents that connection's app was given (ADR-0047 D2/D3). The role comes from WHICH bearer the
  // connection presented (admitRequest: GUI token → gui, shared token → ai) — never from a header (#730).
  // `modern` (#907/#909): ONE request of a 2026-07-28 leg (the AI's, keyed on its attach handle, or the GUI's) — no
  // per-connection active doc and no select_document. The front doc (ADR-0038 D1) is the default for the GUI's OWN calls
  // only: an AI's call never falls back to what the human happens to look at (#1009, ADR-0047 D2 — defaultDocId).
  // `connKey`: the approval key of an AI connection (session id / attach handle) — whose app its permissions belong to.
  const frontDoc = (): string | undefined => frontDocOf(focus.get(), registry);
  const makeHostCtx = (aiClient: boolean, connKey: () => string | undefined, modern?: { attachId: string | undefined }): HostContext => ({
    ...(aiClient ? sharing.forConnection(connKey) : { registry, sharing }),
    active: aiClient ? () => undefined : (extra) => { const s = modern ? undefined : sidOf(extra); return (s ? activeByConn.get(s) : undefined) ?? frontDoc(); },
    setActive: aiClient || modern ? () => {} : (extra, docId) => { const s = sidOf(extra); if (s) activeByConn.set(s, docId); },
    sharedOnly: aiClient,
    outputDir: opts.outputDir,
    stateless: modern ? true : undefined,
    guiClient: !aiClient,
    admitCall: aiClient ? (modern ? admitCallBy(() => modern.attachId, true) : admitCall) : undefined,
    approvals: aiClient ? undefined : approvals,
    templates,
    focus,
    memos,
    changes,
    onMutated: (e, tool, opId, changedIndices) => {
      const entry = realEntryOf(e);
      noteCommitted(e, tool); // #1019: whose change it is, and what its maker knows now
      memos.sync(entry.docId, entry.session.deck?.slides ?? [], changedIndices); // #862: keep memos on their slides
      // D4: the pre-change deck is the top of the undo past (commitMutation just pushed it). undo/redo are no new change
      // (their "before" is not past.at(-1)); a human undo still splits the AI's batch.
      if (tool !== "undo" && tool !== "redo") changes.record(entry.docId, aiClient ? "ai" : "gui", tool, entry.history.past.at(-1) ?? null, entry.session.deck, changedIndices, undefined, permissionOf(e));
      else if (!aiClient) changes.record(entry.docId, "gui", tool, null, null, undefined);
      broadcastGui("deckChanged", deckChangedPayload(entry, opId, aiClient ? "ai" : "gui", changedIndices));
    },
    // #616: deck unchanged, template replaced → the SAME deckChanged with templateChanged:true (案 A: no new notification).
    onTemplateChanged: (entry) => broadcastGui("deckChanged", deckChangedPayload(realEntryOf(entry), undefined, aiClient ? "ai" : "gui", undefined, { templateName: entry.session.meta.templateName })),
    notifyOpened: (entry: DocEntry) => broadcastGui("documentOpened", { docId: realEntryOf(entry).docId, title: entry.title, slideCount: entry.session.deck?.slides.length ?? 0 }),
    notifyClosed: (docId) => {
      sharing.dropDoc(docId);
      memos.dropDoc(docId);
      changes.dropDoc(docId);
      broadcastGui("documentClosed", { docId });
    },
  });

  const forgetConn = (key: string): void => {
    book.forget(key);
    sharing.dropConn(key);
  };

  const readBody = (req: IncomingMessage): Promise<unknown> =>
    new Promise((resolve) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => { try { resolve(raw ? JSON.parse(raw) : undefined); } catch { resolve(undefined); } });
      req.on("error", () => resolve(undefined));
    });

  // #907: the modern leg serves AI clients only — the GUI token never reaches it (the GUI stays on its session).
  const modernLeg = createModernLeg((attachId) => buildServer(createSession(null), { host: makeHostCtx(true, () => attachId, { attachId }), registerResources: false, metrics }));
  // #909 (ADR-0045 D4): the GUI's 2026-07-28 endpoint — GUI token only, its own event bus.
  const guiLeg = createGuiLeg(() => buildServer(createSession(null), { host: makeHostCtx(false, () => undefined, { attachId: undefined }), registerResources: false, metrics }));

  const httpServer: Server = createServer(async (req, res) => {
    try {
      const roleHeader = req.headers["x-slidecraft-role"];
      const adm = admitRequest(
        { host: req.headers.host, origin: req.headers.origin as string | undefined, authorization: req.headers.authorization, role: Array.isArray(roleHeader) ? roleHeader.join(",") : roleHeader },
        sec,
      );
      if ("status" in adm) { res.writeHead(adm.status, { "content-type": "text/plain" }).end(adm.message); return; }
      const role = adm.role;
      const aiClient = role === "ai";
      const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (req.method === "POST" && path.startsWith("/auth/")) { await handleAuth(path, req, res); return; }
      if (path === GUI_PATH) {
        if (aiClient) { res.writeHead(403, { "content-type": "text/plain" }).end("the GUI endpoint needs the GUI token"); return; }
        await guiLeg.serve(req, res, req.method === "POST" ? await readBody(req) : undefined);
        return;
      }
      const existing = req.headers["mcp-session-id"] as string | undefined;
      const conn = existing ? conns.get(existing) : undefined;
      // A session opened by the GUI stays the GUI's: the shared token cannot ride its session id (#730).
      if (conn && conn.role !== role) { res.writeHead(403, { "content-type": "text/plain" }).end("session role mismatch"); return; }

      if (req.method === "POST") {
        const body = await readBody(req);
        if (!conn && (await modernLeg.isModernPost(req, body))) {
          if (!aiClient) { res.writeHead(403, { "content-type": "text/plain" }).end("the GUI uses its session"); return; }
          await modernLeg.serve(req, res, body);
          return;
        }
        let transport = conn?.transport;
        if (!transport) {
          if (!isInitializeRequest(body)) { res.writeHead(400, { "content-type": "text/plain" }).end("no session"); return; }
          const applyAs = aiClient ? applicationOf(body.params.clientInfo, req) : undefined;
          if (applyAs === null) { res.writeHead(400, { "content-type": "text/plain" }).end("bad client id"); return; }
          const server = buildServer(createSession(null), { host: makeHostCtx(aiClient, () => t.sessionId), registerResources: false, metrics });
          const t: NodeStreamableHTTPServerTransport = new NodeStreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
            onsessioninitialized: (id) => {
              conns.set(id, { server, transport: t, role });
              if (applyAs) book.apply(id, applyAs.info, applyAs.via ?? { kind: "session", sessionId: id }); // #727: the AI applies
            },
          });
          t.onclose = () => { const id = t.sessionId; if (id) { conns.delete(id); activeByConn.delete(id); forgetConn(id); } };
          await server.connect(t);
          transport = t;
        }
        await transport.handleRequest(req, res, body);
      } else if (req.method === "GET" || req.method === "DELETE") {
        const transport = conn?.transport;
        if (!transport) { res.writeHead(400, { "content-type": "text/plain" }).end("no session"); return; }
        await transport.handleRequest(req, res);
      } else {
        res.writeHead(405, { "content-type": "text/plain" }).end("method not allowed");
      }
    } catch {
      if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" }).end("internal error");
    }
  });

  // #727 (D3-4): the stdio adapter's side channel — a single-use nonce to sign, and the one-time claim that
  // hands the applicant its secret after [許可]. Both sit behind the same admission (shared token) as /mcp.
  async function handleAuth(path: string, req: IncomingMessage, res: import("http").ServerResponse): Promise<void> {
    const json = (status: number, v: unknown): void => { res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(v)); };
    if (path === "/auth/nonce") return json(200, { nonce: book.issueNonce() });
    if (path === "/auth/apply") {
      // #907 (ADR-0045 D1): the modern adapter's application — the SAME headers and clientInfo rule as an
      // initialize-time application (applicationOf, R8), answered with the attach handle its requests then carry.
      const b = (await readBody(req)) as { clientInfo?: unknown } | undefined;
      const applyAs = applicationOf(b?.clientInfo, req);
      if (applyAs?.via?.kind !== "adapter") return json(400, { error: "an adapter client id is required" });
      const attachId = randomBytes(24).toString("base64url");
      for (const old of ais.add(attachId, applyAs.via.clientId)) forgetConn(old);
      book.apply(attachId, applyAs.info, applyAs.via);
      return json(200, { attachId });
    }
    if (path === "/auth/release") {
      // #1008: the adapter exits (or leaves this host) and gives its handle back; an application still waiting goes with it.
      const b = (await readBody(req)) as { attachId?: unknown } | undefined;
      const released = typeof b?.attachId === "string" && ais.remove(b.attachId);
      if (released) forgetConn(b.attachId as string);
      return json(200, { released });
    }
    if (path !== "/auth/claim") return json(404, { error: "not-found" });
    const b = (await readBody(req)) as { clientId?: unknown; claim?: unknown } | undefined;
    const secret = typeof b?.clientId === "string" && typeof b.claim === "string" ? book.redeemClaim(b.clientId, b.claim) : undefined;
    return secret ? json(200, { secret }) : json(404, { error: "not-granted" });
  }

  await new Promise<void>((resolve) => httpServer.listen(opts.port ?? 5174, bindHost, resolve));
  const port = (httpServer.address() as AddressInfo).port;
  const url = `http://${bindHost}:${port}/mcp`;

  if (opts.hostJsonPath) {
    const hs: HostHandshake = { url, token, pid: process.pid, startedAt: new Date().toISOString() };
    writeHostJson(opts.hostJsonPath, hs);
  }

  const close = async (): Promise<void> => {
    for (const c of conns.values()) { try { await c.transport.close(); } catch { /* ignore */ } }
    await modernLeg.close().catch(() => {});
    await guiLeg.close().catch(() => {});
    conns.clear();
    activeByConn.clear();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    if (opts.hostJsonPath) clearHostJson(opts.hostJsonPath);
  };

  return { url, port, token, guiToken, registry, close };
}

const CLIENT_ID = /^[A-Za-z0-9_-]{8,128}$/;
const header = (req: IncomingMessage, name: string): string | undefined => {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
};

/** #727: what an AI's `initialize` applies as. An adapter (stdio, #728) names its client id + one-time claim, or a
 *  nonce + HMAC proof; anything else is HTTP direct (bound to the session id the transport mints — `via`
 *  undefined here). null = a malformed client id (refused 400). clientInfo is display text, clipped. */
function applicationOf(clientInfo: unknown, req: IncomingMessage): { info: ClientInfo; via?: ApplyVia } | null {
  const info: ClientInfo = clientInfoOf(clientInfo); // the SAME normalization the adapter proves with (R8)
  const clientId = header(req, "x-slidecraft-client-id");
  if (clientId === undefined) return { info };
  if (!CLIENT_ID.test(clientId)) return null;
  return { info, via: { kind: "adapter", clientId, claim: header(req, "x-slidecraft-client-claim"), nonce: header(req, "x-slidecraft-client-nonce"), proof: header(req, "x-slidecraft-client-proof") } };
}

/** #907: a modern AI request without a live attach handle — it did not apply through the adapter. */
const NO_ATTACH = new GuardError("この接続は MCP 2026-07-28 で、SlideCraft への申し込みがありません。AI アプリには `slidecraft-mcp`（stdio）を登録してください。協働ホストへ HTTP で直接つなぐ場合は 2025 系の版でつないでください。", "authorization-denied");

/** #1008: a handle this host does not know (given back, or dropped as the least recently used). Not the human's refusal —
 *  the adapter applies again with its kept secret and repeats the call (adaptive-front.ts). */
const EXPIRED = new GuardError("この接続の申し込みは期限切れです。もう一度申し込んでから、同じ呼び出しをやり直してください。", "authorization-expired");

/** The never-silent refusal for an AI call that is not (or no longer) allowed. */
function refusal(st: ConnStatus | undefined, reason?: DenyReason): GuardError {
  if (st === "denied" && reason === "proof-failed")
    return new GuardError("この AI クライアントは許可済みの組（名前・版・client ID）を名乗りましたが、その許可の証明に失敗したため拒否しました（理由: proof-failed）。正規のクライアントが証明を失った場合は、SlideCraft の上部バーの「AI」→「…」→「接続の設定」→「つながらないとき」→「詳細」の「接続を許可したクライアント」で許可を取り消してから、つなぎ直してください。", "authorization-denied");
  if (st === "denied") return new GuardError("SlideCraft の GUI でこの接続は拒否されました。GUI の deck には触れられません。", "authorization-denied");
  if (st === "revoked") return new GuardError("SlideCraft の GUI でこの接続の許可が取り消されました。つなぎ直すと、もう一度許可を求めます。", "authorization-revoked");
  return new GuardError("SlideCraft の画面に「接続を求めています」というダイアログが出ています。利用者に［許可］を押してもらってください。許可した後に同じ呼び出しをやり直してください。", "authorization-pending");
}
