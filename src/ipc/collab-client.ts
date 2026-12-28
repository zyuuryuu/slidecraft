/**
 * collab-client.ts — the webview's MCP CLIENT half of P2 collaboration. The GUI connects to the
 * local collab host (host.ts) as an equal MCP client: it drives the engine via tool calls (human
 * edits round-trip here in P2.5) and SUBSCRIBES to the host's deckChanged / documentOpened /
 * documentClosed notifications so the live deck projection updates as the AI works. React rendering
 * lives elsewhere (P2.4 UI); this module is the transport + event plumbing, testable headless
 * against createCollabHost.
 *
 * `fetch` is injected: the Tauri webview passes the Rust plugin-http fetch (no browser Origin, no
 * CORS, reaches loopback) — the same reason the bearer token, not Origin, is the trust boundary.
 * Tests pass Node's global fetch.
 *
 * #730: the ROLE is decided by the host from WHICH token is presented — the GUI-only token (handed to the
 * webview by Rust from the READY line) makes this a GUI connection; the shared host.json token an AI one.
 * There is no role header any more (a self-declared role is refused without the GUI token).
 *
 * #909 (ADR-0045 D4): the GUI speaks MCP 2026-07-28 to the host's `/gui` endpoint — every call is one stateless
 * POST, and the host's events arrive as `notifications/resources/updated` on one `subscriptions/listen` stream
 * (gui-events.ts decodes them back to the same payloads). If that stream drops, it is re-opened and `onResync`
 * fires so the caller re-reads what it may have missed. `as: "direct-ai"` keeps the 2025-era session to `/mcp`,
 * i.e. an AI app that connects to the host over HTTP directly (tests drive the AI side with it).
 */
import { Client, StreamableHTTPClientTransport, type McpSubscription } from "@modelcontextprotocol/client";
import { GUI_PATH, GUI_SUBSCRIPTIONS, readGuiUpdate, type GuiEvent } from "../mcp/gui-events";

const NOTIFY = "notifications/slidecraft/";
const RELISTEN_MS = 1000;
/** The version is written by scripts/bump-version.mjs: keep it in this one place. */
const CLIENT_INFO = { name: "slidecraft-gui", version: "0.7.0" };

/** `origin` / `changedIndices` are ADDITIVE (#407): who caused it (host's view of the connection role)
 *  and which slides changed (0-based, post-change deck; absent = granularity unknown). */
/** `templateChanged`/`templateName` (#616, ADDITIVE): the doc's TEMPLATE was replaced at this rev (deck unchanged). */
export interface DeckChangedEvent { docId: string; rev: number; opId?: string; origin?: "ai" | "gui"; changedIndices?: number[]; templateChanged?: boolean; templateName?: string; }
export interface DocumentOpenedEvent { docId: string; title: string; slideCount: number; }
export interface DocumentClosedEvent { docId: string; }

export interface CollabEvents {
  onDeckChanged?(e: DeckChangedEvent): void;
  onDocumentOpened?(e: DocumentOpenedEvent): void;
  onDocumentClosed?(e: DocumentClosedEvent): void;
  /** #727 (GUI connections only): the approval state changed (an AI applied / was decided / revoked). */
  onClientApprovalsChanged?(e: { pending: number }): void;
  /** #727 (GUI connections only): an allowed AI made its first tool call — seed the deck, lock edits. */
  onAiActive?(e: { seedRequested: boolean }): void;
  /** #909: the event stream was re-opened after a drop — events in between may be lost, so re-read the state. */
  onResync?(): void;
}

export interface CollabClientOptions {
  url: string;
  /** the bearer to present: the GUI-only token (→ GUI: sees all docs) or the shared token (→ AI). */
  token: string;
  /** inject the Tauri plugin-http fetch in the webview; omit in tests (uses global fetch). */
  fetch?: typeof fetch;
  events?: CollabEvents;
  /** "gui" (default): the GUI's 2026-07-28 endpoint. "direct-ai": a 2025-era session as an HTTP-direct AI app. */
  as?: "gui" | "direct-ai";
}

/** A thin, typed wrapper over the MCP client for the collab host. */
export class CollabClient {
  private readonly opts: CollabClientOptions;
  private readonly client: Client;
  private readonly transport: StreamableHTTPClientTransport;
  private readonly gui: boolean;
  private sub: McpSubscription | undefined;
  private closed = false;

  constructor(opts: CollabClientOptions) {
    this.opts = opts;
    this.gui = (opts.as ?? "gui") === "gui";
    this.transport = new StreamableHTTPClientTransport(this.gui ? new URL(GUI_PATH, opts.url) : new URL(opts.url), {
      requestInit: { headers: { Authorization: `Bearer ${opts.token}` } },
      fetch: opts.fetch,
    });
    if (this.gui) {
      this.client = new Client(CLIENT_INFO, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
      this.client.setNotificationHandler("notifications/resources/updated", (n) => {
        const u = readGuiUpdate(n.params);
        if (u) this.dispatch(u.event, u.payload);
      });
    } else {
      this.client = new Client(CLIENT_INFO);
      this.client.fallbackNotificationHandler = async (n) => {
        if (n.method.startsWith(NOTIFY)) this.dispatch(n.method.slice(NOTIFY.length) as GuiEvent, (n.params ?? {}) as Record<string, unknown>);
      };
    }
  }

  async connect(): Promise<void> {
    await this.client.connect(this.transport);
    if (this.gui) await this.listen();
  }

  /** Open the event stream; when it drops (not by close()), re-open it and tell the caller to re-read. */
  private async listen(): Promise<void> {
    const sub = await this.client.listen({ resourceSubscriptions: [...GUI_SUBSCRIPTIONS] });
    this.sub = sub;
    void sub.closed.then((how) => {
      if (how === "local" || this.closed) return;
      const retry = (): void => {
        if (this.closed) return;
        this.listen().then(() => this.opts.events?.onResync?.(), () => setTimeout(retry, RELISTEN_MS));
      };
      setTimeout(retry, how === "graceful" ? RELISTEN_MS * 5 : RELISTEN_MS);
    });
  }

  /** Call a host tool and return its parsed result JSON. An UNMODELED crash (isError:true) throws; a
   *  MODELED failure — a guard rejection (out-of-range/未オープン → { ok:false, code }) or a domain
   *  reject ({ ok:false }) — is returned for the caller to branch on (error-contract unification). */
  async callTool<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const res = (await this.client.callTool({ name, arguments: args })) as { content: { text?: string }[]; isError?: boolean };
    const text = res.content[0]?.text ?? "null";
    if (res.isError) throw new Error(text);
    return JSON.parse(text) as T;
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.sub?.close().catch(() => {});
    await this.client.close();
  }

  /** One dispatch for both paths: the event name and payload are the host's, whichever wire carried them. */
  private dispatch(event: GuiEvent, params: Record<string, unknown>): void {
    const ev = this.opts.events;
    if (!ev) return;
    if (event === "deckChanged") ev.onDeckChanged?.(params as unknown as DeckChangedEvent);
    else if (event === "documentOpened") ev.onDocumentOpened?.(params as unknown as DocumentOpenedEvent);
    else if (event === "documentClosed") ev.onDocumentClosed?.(params as unknown as DocumentClosedEvent);
    else if (event === "clientApprovalsChanged") ev.onClientApprovalsChanged?.(params as { pending: number });
    else if (event === "aiActive") ev.onAiActive?.(params as { seedRequested: boolean });
  }
}
