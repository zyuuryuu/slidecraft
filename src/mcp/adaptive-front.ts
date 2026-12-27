/**
 * adaptive-front.ts — #728 (ADR-0040 D2): the stdio adapter (`slidecraft mcp`) as a small state machine that
 * RE-DISCOVERS the GUI's collab host in front of each tool call, instead of once at startup (ADR-0033 D2, now
 * partly superseded). It routes raw JSON-RPC between three wires:
 *  - local: the AI (stdio, behind the #518 discover-probe filter);
 *  - solo:  the in-process solo server (kept alive the whole time — the AI's `initialize` is always its);
 *  - the host (an Attachment from host-attach.ts) while forwarding.
 * The transitions themselves are pure (front-decide.ts). This file only applies them:
 *  - a tool call while solo → decideSoloCall → attach + forward THIS call, or answer solo (maybe with a `note`);
 *  - a forward that fails → decideHostLost → re-attach to a new host, or back to solo (deck-less) + `note`;
 *  - each switch tells the AI `notifications/tools/list_changed` (solo and collab lists differ slightly) — through the
 *    solo server (deps.listChanged), whose SDK entry frames it for the AI's era (#908);
 *  - a forwarded result's code: authorization-denied → solo against that launch; -revoked → drop the secret and
 *    apply again; a result that passed the host's call gate → redeem the one-time claim (verdictOf; an SDK-level
 *    refusal such as an unknown tool proves nothing and never spends it);
 *  - authorization-expired (the host dropped this handle, #1008) → apply again and repeat the call, once;
 *  - a host that answered the ping but refused the attach → solo answers with a `note` (never silent).
 * Holds no deck state while forwarding (ADR-0033: the host is the only control plane then).
 *
 * #908 (ADR-0045 D3): BOTH eras. The AI's era is read off its traffic — `initialize` (2025) or a `_meta` claim
 * (2026-07-28) — and the solo server (serveStdio in cli.ts) answers either. Forwarding is one POST per REQUEST to
 * the host's 2026-07-28 leg: a 2025-era AI's request gets the claim added (withModernClaim) and its reply loses the
 * 2026-only keys (toLegacyReply). `server/discover` and `subscriptions/listen` belong to the AI's connection, so
 * they always stay with solo; notifications and responses are not forwarded (a 2026-07-28 host sends no requests).
 *
 * Known limit: a call already delivered to a host that dies before answering is not answered here (the AI's own
 * request timeout applies); the NEXT call notices and switches. The host-start/stop e2e is #728's follow-up (c).
 */
import { isJSONRPCNotification, isJSONRPCRequest, type JSONRPCMessage, type RequestId } from "@modelcontextprotocol/server";
import { forwardBanner } from "./cli-banner";
import { decideHostLost, decideSoloCall, frontNoteText, hostKey, type FrontNote } from "./front-decide";
import { initParamsOf, initParamsOfMeta, modernClaimOf, toLegacyReply, withModernClaim, type Attachment, type FrontWire, type InitParams } from "./host-attach";
import type { HostHandshake } from "./host-json";
import { withNote, type ToolResult } from "./tool-result";

export type { Attachment, FrontWire } from "./host-attach";

export interface AdaptiveFrontDeps {
  local: FrontWire;
  solo: FrontWire;
  /** the solo doc holding a deck (host-core.openDeckDocId), or null */
  soloDeckDocId(): string | null;
  watch: { live(): Promise<HostHandshake | null>; markDead(h: HostHandshake): void };
  attach(host: HostHandshake, init: InitParams): Promise<Attachment>;
  /** tell the AI its tool list changed — through the solo server, so the frame fits the AI's era (#908) */
  listChanged(): Promise<void> | void;
  /** one stderr line (banners, switches) */
  log(line: string): void;
}

/** Methods that belong to the AI's own connection (its era, its subscriptions) — always answered by solo (#908). */
const CONNECTION_METHODS = new Set(["server/discover", "subscriptions/listen"]);
const isResponse = (m: JSONRPCMessage): m is JSONRPCMessage & { id: RequestId } => !("method" in m) && "id" in m;

/** What a forwarded tools/call reply says about this client's approval.
 *  - a guard code: the {ok:false, code} envelope (tool-result.ts) — authorization-* are the host's call gate;
 *  - "admitted": a normal tool result (isError absent/false) whose code, if any, is not authorization-* — only a
 *    call that passed the gate (tool-profiles.gateCall) can produce one;
 *  - "unknown": a JSON-RPC error or an isError result. The SDK answers an unknown tool / bad arguments itself,
 *    BEFORE the handler (so before the gate): such a reply proves nothing about approval (#735 review). */
export function verdictOf(reply: unknown): { code: string } | "admitted" | "unknown" {
  const r = (reply as { result?: ToolResult }).result;
  if (!r || r.isError === true) return "unknown";
  const first = r.content?.[0];
  if (first?.type === "text") {
    try {
      const v = JSON.parse(first.text) as { ok?: unknown; code?: unknown };
      if (v && v.ok === false && typeof v.code === "string") return v.code.startsWith("authorization-") ? { code: v.code } : "admitted";
    } catch {
      /* plain text from a tool that passed the gate */
    }
  }
  return "admitted";
}

export class AdaptiveFront {
  private att: Attachment | undefined;
  private init: InitParams = initParamsOf(undefined);
  /** the AI's protocol era, read off its traffic (#908); undefined until its first request */
  private era: "legacy" | "modern" | undefined;
  private deniedKey: string | undefined;
  /** the next solo tool-call result carries this note (set when forwarding ended because the host was lost) */
  private pendingNote: FrontNote | undefined;
  /** tool calls answered by solo that get a note: request id → note text */
  private readonly soloNotes = new Map<RequestId, string>();
  /** tool calls forwarded to the host: request id → the attachment they went to */
  private readonly forwarded = new Map<RequestId, { att: Attachment; m: JSONRPCMessage }>();
  /** tool calls repeated once because the host had dropped this adapter's attach handle (#1008) */
  private readonly repeated = new Set<RequestId>();
  private queue: Promise<void> = Promise.resolve();
  private closed = false;
  private resolveDone: () => void = () => {};
  readonly done: Promise<void> = new Promise((r) => (this.resolveDone = r));

  private readonly d: AdaptiveFrontDeps;

  constructor(deps: AdaptiveFrontDeps) {
    this.d = deps;
  }

  get mode(): "solo" | "forward" {
    return this.att ? "forward" : "solo";
  }

  async start(): Promise<void> {
    const { local, solo } = this.d;
    local.onmessage = (m) => this.serial(() => this.fromLocal(m));
    solo.onmessage = (m) => void this.fromSolo(m);
    local.onclose = () => void this.close();
    local.onerror = (e) => this.d.log(`slidecraft mcp: local error — ${e.message}\n`);
    solo.onerror = (e) => this.d.log(`slidecraft mcp: solo error — ${e.message}\n`);
    await solo.start();
    await local.start();
  }

  /** Local messages are handled one at a time, in order (a decision may read host.json, ping and attach). */
  private serial(fn: () => Promise<void>): void {
    this.queue = this.queue.then(fn).catch((e: unknown) => this.d.log(`slidecraft mcp: ${e instanceof Error ? e.message : String(e)}\n`));
  }

  private async fromLocal(m: JSONRPCMessage): Promise<void> {
    if (isJSONRPCRequest(m)) {
      if (m.method === "initialize") {
        this.era = "legacy";
        this.init = initParamsOf(m.params); // the ONE place clientInfo is remembered (ADR-0040 D2 / ADR-0038)
        return this.toSolo(m);
      }
      const claim = modernClaimOf(m.params);
      if (claim) {
        this.era = "modern";
        this.init = initParamsOfMeta(claim.meta); // 2026-07-28: every request carries the client's identity
      }
      if (CONNECTION_METHODS.has(m.method)) return this.toSolo(m);
      if (m.method === "tools/call" && !this.att) return this.soloCall(m);
      return this.route(m);
    }
    if (isJSONRPCNotification(m) && m.method === "notifications/initialized") return this.toSolo(m); // the AI↔solo handshake
    return this.route(m);
  }

  private async route(m: JSONRPCMessage): Promise<void> {
    if (this.att) return this.forward(m);
    if (isJSONRPCRequest(m) && m.method === "tools/call") return this.soloCall(m);
    return this.toSolo(m);
  }

  /** A tool call while solo: decide in front of it (ADR-0040 D2). */
  private async soloCall(m: JSONRPCMessage & { id: RequestId }): Promise<void> {
    const docId = this.d.soloDeckDocId();
    const step = decideSoloCall({ soloHasDeck: docId !== null, live: await this.d.watch.live(), deniedKey: this.deniedKey });
    let attachError: string | undefined;
    if (step.kind === "attach") {
      const err = await this.tryAttach(step.host);
      if (err === undefined) return this.forward(m);
      attachError = err;
    }
    // never silent: a host that answered the ping but refused the attach is told to the AI, not only to stderr
    const note: FrontNote | undefined = attachError !== undefined ? "attach-failed" : step.kind === "solo" ? step.note ?? this.takePendingNote() : this.takePendingNote();
    if (attachError !== undefined) this.pendingNote = undefined;
    if (note) this.soloNotes.set(m.id, frontNoteText(note, { docId: docId ?? undefined, reason: attachError }));
    return this.toSolo(m);
  }

  private takePendingNote(): FrontNote | undefined {
    const n = this.pendingNote;
    this.pendingNote = undefined;
    return n;
  }

  private async toSolo(m: JSONRPCMessage): Promise<void> {
    await this.d.solo.send(m);
  }

  private async fromSolo(m: JSONRPCMessage): Promise<void> {
    if (isResponse(m)) {
      const note = this.soloNotes.get(m.id);
      if (note !== undefined) {
        this.soloNotes.delete(m.id);
        const r = m as { result?: ToolResult };
        if (r.result?.content) m = { ...m, result: withNote(r.result, note) } as JSONRPCMessage;
      }
    }
    await this.send(m);
  }

  private async send(m: JSONRPCMessage): Promise<void> {
    if (this.closed) return;
    await this.d.local.send(m).catch((e: unknown) => this.d.log(`slidecraft mcp: local send failed — ${e instanceof Error ? e.message : String(e)}\n`));
  }

  /** Attach to `host`; undefined on success, else why not (the router answers solo and says so). */
  private async tryAttach(host: HostHandshake): Promise<string | undefined> {
    let att: Attachment;
    try {
      att = await this.d.attach(host, this.init);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      this.d.watch.markDead(host); // not retried until host.json changes (no timeout on every call)
      this.d.log(`slidecraft mcp: could not connect to the GUI host at ${host.url} — staying solo (${why})\n`);
      return why;
    }
    att.wire.onmessage = (msg) => void this.fromHost(att, msg);
    att.wire.onerror = (e) => this.d.log(`slidecraft mcp (forward): host error — ${e.message}\n`);
    this.att = att;
    this.pendingNote = undefined;
    this.d.log(forwardBanner(host.url)); // the same line --doctor parses (cli-banner.ts, R8)
    await this.notifyListChanged();
    return undefined;
  }

  /** Leave forward mode (the router never holds two hosts). */
  private async detach(att: Attachment): Promise<void> {
    if (this.att === att) this.att = undefined;
    await att.close().catch(() => {});
  }

  private async notifyListChanged(): Promise<void> {
    if (this.closed) return;
    await Promise.resolve(this.d.listChanged()).catch((e: unknown) => this.d.log(`slidecraft mcp: list_changed failed — ${e instanceof Error ? e.message : String(e)}\n`));
  }

  private async forward(m: JSONRPCMessage): Promise<void> {
    const att = this.att!;
    if (!isJSONRPCRequest(m)) return; // one POST per request; notifications/responses have no 2026-07-28 leg here
    if (m.method === "tools/call") this.forwarded.set(m.id, { att, m });
    if (this.era !== "modern") m = withModernClaim(m, this.init);
    // Not awaited inside the queue beyond the send itself: a failure re-enters the queue as "host lost".
    att.wire.send(m).catch((e: unknown) => this.serial(() => this.hostLost(att, m, e)));
  }

  /** Sending to `att` failed: the host stopped answering (ADR-0040 D2, forward row). */
  private async hostLost(att: Attachment, m: JSONRPCMessage, e: unknown): Promise<void> {
    if (isJSONRPCRequest(m)) this.forwarded.delete(m.id);
    if (this.att === att) {
      this.d.log(`slidecraft mcp: the GUI host at ${att.host.url} stopped answering (${e instanceof Error ? e.message : String(e)})\n`);
      await this.detach(att);
      this.d.watch.markDead(att.host);
      const step = decideHostLost(await this.d.watch.live(), att.host);
      if (!(step.kind === "attach" && (await this.tryAttach(step.host)) === undefined)) {
        this.pendingNote = "host-lost";
        this.d.log("slidecraft mcp: back to solo (no deck)\n");
        await this.notifyListChanged();
      }
    }
    return this.route(m); // this very message, under the new mode
  }

  private async fromHost(att: Attachment, m: JSONRPCMessage): Promise<void> {
    if (isJSONRPCRequest(m)) return; // a 2026-07-28 host asks nothing of the client (input_required instead)
    if (!isResponse(m)) return this.att === att ? this.send(m) : undefined; // notifications of a stale host are dropped
    return this.fromHostReply(att, this.era !== "modern" ? toLegacyReply(m) : m);
  }

  private async fromHostReply(att: Attachment, reply: JSONRPCMessage & { id: RequestId }): Promise<void> {
    let m: JSONRPCMessage = reply;
    const via = this.forwarded.get(reply.id);
    if (via?.att === att) {
      this.forwarded.delete(reply.id);
      const verdict = verdictOf(m);
      if (typeof verdict === "object" && verdict.code === "authorization-expired" && !this.repeated.has(reply.id)) {
        this.repeated.add(reply.id);
        return this.serial(() => this.reapply(att, via.m));
      }
      this.repeated.delete(reply.id);
      const note = await this.afterForwardedCall(att, verdict);
      if (note) {
        const r = m as { result?: ToolResult };
        if (r.result?.content) m = { ...m, result: withNote(r.result, frontNoteText(note, {})) } as JSONRPCMessage;
      }
    }
    return this.send(m);
  }

  /** #1008: the host no longer knows this handle (not the human's refusal) → apply again there and repeat the call.
   *  Calls that expired together re-apply once: the later ones find a newer attachment and are just routed. */
  private async reapply(att: Attachment, m: JSONRPCMessage): Promise<void> {
    if (this.att === att) {
      await this.detach(att);
      if ((await this.tryAttach(att.host)) !== undefined) {
        this.pendingNote = "host-lost";
        await this.notifyListChanged();
      }
    }
    return this.route(m);
  }

  /** ADR-0040 D3-3/D3-5: what a forwarded call's outcome means for the adapter. */
  private async afterForwardedCall(att: Attachment, verdict: ReturnType<typeof verdictOf>): Promise<FrontNote | undefined> {
    if (verdict === "admitted") {
      void att.afterAdmitted(); // keep the secret for the next launch (settled once the host hands it over)
      return undefined;
    }
    if (verdict === "unknown") return undefined; // proves nothing either way — the claim stays for a later call
    const { code } = verdict;
    if (code === "authorization-pending") return undefined; // the host's text already asks for [許可]
    if (code === "authorization-denied") {
      this.deniedKey = hostKey(att.host);
      if (this.att === att) {
        await this.detach(att);
        this.d.log("slidecraft mcp: the GUI denied this client — staying solo\n");
        await this.notifyListChanged();
      }
      return "denied-stay-solo";
    }
    if (code === "authorization-revoked") {
      att.forgetSecret();
      if (this.att === att) {
        await this.detach(att);
        this.serial(async () => {
          if (!this.att && (await this.tryAttach(att.host)) !== undefined) await this.notifyListChanged();
        });
      }
      return "reapplied";
    }
    return undefined;
  }

  /** The AI went away (stdin ended / transport closed): drop the host connection too, so nothing keeps the
   *  process alive (an open SSE stream to the host would). */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.att) await this.detach(this.att);
    await this.d.solo.close().catch(() => {});
    this.resolveDone();
  }
}
