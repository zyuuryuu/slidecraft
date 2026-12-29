/**
 * collab-projection.ts — the P2.4 LIVE PROJECTION. Keeps a webview deck view in lock-step with the
 * collab host's truth: owns a gui-role CollabClient and, whenever the host signals a change
 * (deckChanged / documentOpened push, OR a poll tick), PULLs the target doc via get_deck and hands
 * the fresh DeckIR to onDeck so React can `setDeck(next, 'commit')` — the undoable projection the
 * design specifies.
 *
 * Why both push AND poll: the SSE notification stream over the Tauri plugin-http fetch is the
 * design's biggest unproven risk. The poll is the RELIABLE floor (plain POSTs always work); push is
 * the low-latency bonus. Both funnel through ONE rev-guarded, serialized pump so a doc is applied
 * exactly once per rev no matter how many signals race in.
 *
 * #616: a TEMPLATE-only change (AI augment/adjust_template) is its own rev with `templateRev === rev` in
 * list_documents → the template is pulled out of save_project (.scft; no new read tool) and handed to onTemplate.
 * Which of deck/template to pull per tick is decided by planPull (collab-pull-plan.ts).
 *
 * Pure (no React / no Tauri): the hook injects the Tauri plugin-http fetch; tests drive it against a
 * real createCollabHost over Node's global fetch.
 */
import { CollabClient, type DeckChangedEvent } from "./collab-client";
import type { DeckIR } from "../engine/slide-schema";
import { openProject } from "../engine/project-io";
import { planPull } from "./collab-pull-plan";
import type { DocSummary, FollowTarget, ProjectedDeck, ProjectedTemplate, SendResult, UndoResult } from "./collab-projection-types";

export type CollabStatus = "idle" | "connecting" | "connected" | "error";

export type { DocSummary, FollowTarget, ProjectedDeck, ProjectedTemplate, SendResult, UndoResult } from "./collab-projection-types";

export interface CollabProjectionOptions {
  url: string;
  /** #730: the GUI-only bearer from start_collab (Rust read it off the READY line). The projection IS
   *  the human's webview, so it always connects as the GUI — the shared host.json token would make it an AI. */
  guiToken: string;
  /** inject the Tauri plugin-http fetch in the webview; omit in tests (Node global fetch). */
  fetch?: typeof fetch;
  /** poll interval (ms) for the rev fallback; 0 disables it (push-only, used by tests). Default 1200. */
  pollMs?: number;
  /** A freshly-pulled deck for a NEW rev (or a newly-adopted doc) → React setDeck(next,'commit'). */
  onDeck(p: ProjectedDeck): void;
  /** #616: the host replaced this doc's template (AI augment/adjust_template). Omit → templates are not pulled. */
  onTemplate?(t: ProjectedTemplate): void;
  onStatus?(s: CollabStatus, detail?: string): void;
  onDocs?(docs: DocSummary[]): void;
  /** #407 follow: fired AFTER the deck at the AI edit's rev was applied via onDeck, with that edit's
   *  changed slide indices (validated against the applied deck). Only AI-origin changes with known
   *  indices; never the human's own edits, and not within `followQuietMs` of one. */
  onFollow?(f: FollowTarget): void;
  /** Suppress follow for this long (ms) after the human sent an edit, so an AI change landing while
   *  they type doesn't yank their view. Default 3000. */
  followQuietMs?: number;
}

export class CollabProjection {
  private readonly client: CollabClient;
  private readonly opts: CollabProjectionOptions;
  private targetDocId: string | null = null;
  private lastDocId: string | null = null;
  private lastRev = -1;
  private readonly revSeen = new Map<string, number>(); // docId → the rev its tab holds
  private readonly justShared = new Set<string>(); // docs the GUI itself put on the host: their tab holds the content already
  // Explicit pause: the GUI's active tab mirrors NO host doc (a local-only tab). Distinct from the
  // initial targetDocId=null (which auto-picks a doc) — while paused, tick() applies nothing so the
  // local tab is never clobbered by a host deck.
  private mirrorPaused = false;
  private pinned = false; // setTargetDoc named a doc: if it goes away, never fall back to ANOTHER one (its deck would land in this tab)
  private poll: ReturnType<typeof setInterval> | null = null;
  private running: Promise<void> | null = null; // the pull going on, with the ones it still owes
  private pending = false;
  private closed = false;
  // P2.5 round-trip: while an edit is being sent, pause pulls (don't re-clobber the optimistic local
  // edit before the send's rev lands). recentSelfOpIds lets us drop the echo of our own edits.
  private sending = false;
  private readonly recentSelfOpIds = new Set<string>();
  private opSeq = 0;
  // #407 follow: the latest AI change's indices, held until the deck at ITS rev is applied (push and
  // pull race; indices are only meaningful against that exact rev's deck).
  private pendingFollow: FollowTarget | null = null;
  private lastSlideCount = 0;
  private lastSelfSendAt = -Infinity;
  // #616: per doc, the templateRev whose template the GUI already has (absent = the one it was opened with).
  private readonly templateRevSeen = new Map<string, number>();
  // A rejected/failed send left an optimistic local edit the host lacks → the next new rev MUST re-pull the deck (even template-only).
  private forceDeckPull = false;

  constructor(opts: CollabProjectionOptions) {
    this.opts = opts;
    this.client = new CollabClient({
      url: opts.url,
      token: opts.guiToken, // GUI token → the host treats this as the GUI (sees ALL docs; private-by-default is for AI)
      fetch: opts.fetch,
      events: {
        onDeckChanged: (e) => this.onRemoteDeckChanged(e),
        onDocumentOpened: () => this.scheduleTick(),
        onDocumentClosed: () => this.scheduleTick(), onResync: () => this.scheduleTick(), // #909 onResync: stream re-opened
      },
    });
  }

  async start(): Promise<void> {
    this.opts.onStatus?.("connecting");
    try {
      await this.client.connect();
    } catch (e) {
      this.opts.onStatus?.("error", msg(e));
      throw e;
    }
    this.opts.onStatus?.("connected");
    await this.pump(); // initial reconcile: adopt + mirror any doc already open
    if (this.closed) return; // the initial reconcile hit a hard error (failAndStop) → don't start polling
    const ms = this.opts.pollMs ?? 1200;
    if (ms > 0) this.poll = setInterval(() => this.scheduleTick(), ms);
  }

  /** Passthrough so the hook can seed (new_project) / inspect through the same connection. */
  callTool<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    return this.client.callTool<T>(name, args);
  }

  /** Pin which doc to mirror (triggers a reconcile); null = pause: the tab in front shows no host doc. */
  setTargetDoc(docId: string | null): void {
    if (docId === null) {
      this.mirrorPaused = true; // a local/no-host tab is active → stop mirroring (don't clobber it)
      return;
    }
    this.mirrorPaused = false;
    this.pinned = true;
    this.targetDocId = docId;
    this.pendingFollow = null; // a tab switch is a human navigation — don't jump on a stale hint
    if (this.justShared.delete(docId)) {
      this.lastDocId = docId; // nothing to pull until someone changes it (a pull could undo what is being typed)
      this.lastRev = this.revSeen.get(docId) ?? -1;
    }
    this.scheduleTick();
  }

  /** The GUI put this doc on the host (「AI に共有」): its tab already holds the content at rev 0. */
  holdsShared(docId: string): void {
    this.revSeen.set(docId, 0);
    this.justShared.add(docId);
  }

  /** P2.5 round-trip: push a per-slide human edit to the host (the single truth). The caller has
   *  already applied it locally (optimistic); we send with `expectedRev` so a stale edit (someone
   *  edited first) is rejected never-silently → we re-pull and report `stale`. The echo of our own
   *  `opId` is suppressed (onRemoteDeckChanged) so we never re-apply our own edit on top of itself. */
  async sendSlideMarkdown(index: number, markdown: string, forDoc?: string): Promise<SendResult> {
    const r = await this.sendOnce(index, markdown, forDoc);
    if (r.stale) await this.pump(); // #1304: the newer deck is applied before the caller sends the edit again
    return r;
  }
  private async sendOnce(index: number, markdown: string, forDoc?: string): Promise<SendResult> {
    const docId = forDoc ?? this.targetDocId; // forDoc: the doc the edit was made in — the tab in front may have changed since
    if (!docId) return { ok: false, message: "ドキュメントが選択されていません" };
    const opId = this.mintOpId();
    this.recentSelfOpIds.add(opId);
    this.lastSelfSendAt = Date.now();
    if (this.recentSelfOpIds.size > 64) this.recentSelfOpIds.delete(this.recentSelfOpIds.values().next().value as string);
    this.sending = true;
    let reconcile = false; // re-pull AFTER `sending` clears (a scheduleTick now would bail in tick())
    try {
      const res = await this.client.callTool<{ ok?: boolean; stale?: boolean; error?: string; rev?: number }>("set_slide_markdown", {
        index,
        markdown,
        docId,
        expectedRev: this.knownRev(docId),
        opId,
      });
      if (res.ok === false) {
        this.recentSelfOpIds.delete(opId);
        reconcile = true; // reconcile local view with host truth
        return { ok: false, stale: !!res.stale, message: res.error ?? (res.stale ? "他のクライアントが先に編集しました（再取得しました）" : "編集を適用できませんでした") };
      }
      if (typeof res.rev === "number") {
        this.advance(docId, res.rev); // so neither the echo nor the poll re-pulls our own edit
      }
      return { ok: true, rev: res.rev };
    } catch (e) {
      this.recentSelfOpIds.delete(opId);
      reconcile = true;
      return { ok: false, message: msg(e) };
    } finally {
      this.sending = false;
      if (reconcile) {
        this.forceDeckPull = true; // D1: re-pull the deck even if the new rev is template-only (collab-pull-plan.ts)
        this.scheduleTick(); // now `sending` is false → tick() will actually pull
      }
    }
  }

  /** P2.5: reroute the GUI Undo/Redo to the HOST's server-side history (single truth). The rolled-back
   *  deck arrives via the normal pull (its deckChanged carries no opId → not suppressed). Returns the
   *  host's canUndo/canRedo in the result; for now the GUI keeps Undo/Redo enabled while connected and
   *  toasts on an empty history (wiring the buttons to these values is a P2.5b refinement). */
  async serverUndo(): Promise<UndoResult> {
    return this.serverHistory("undo");
  }
  async serverRedo(): Promise<UndoResult> {
    return this.serverHistory("redo");
  }
  private async serverHistory(tool: "undo" | "redo"): Promise<UndoResult> {
    const docId = this.targetDocId;
    if (!docId) return { ok: false, reason: "no-document" };
    try {
      const r = await this.client.callTool<UndoResult>(tool, { docId });
      if (r.ok) this.scheduleTick(); // pull the rolled-back deck promptly (the push will also arrive)
      return r;
    } catch (e) {
      return { ok: false, reason: msg(e) };
    }
  }

  /** The rev of the doc's content the GUI holds: the mirrored one, or the last seen before its tab went to the back. */
  private knownRev(docId: string): number {
    return docId === this.lastDocId ? this.lastRev : (this.revSeen.get(docId) ?? -1);
  }
  private advance(docId: string, rev: number): void {
    if (docId === this.lastDocId) this.lastRev = rev;
    this.revSeen.set(docId, rev);
  }

  private mintOpId(): string {
    const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
    return c?.randomUUID ? c.randomUUID() : `op-${++this.opSeq}`;
  }

  /** A deckChanged arrived. If it's the echo of OUR OWN edit (an opId we sent), suppress the re-pull
   *  — we already applied it optimistically — but advance lastRev so the poll doesn't re-pull it.
   *  Anyone else's change (AI edit, undo/redo, foreign/absent opId) → reconcile by pulling. */
  private onRemoteDeckChanged(e: DeckChangedEvent): void {
    if (e.opId && this.recentSelfOpIds.has(e.opId)) {
      this.recentSelfOpIds.delete(e.opId);
      if (e.docId === this.lastDocId && e.rev > this.lastRev) this.lastRev = e.rev;
      return;
    }
    const quiet = Date.now() - this.lastSelfSendAt < (this.opts.followQuietMs ?? 3000);
    if (e.origin === "ai" && e.changedIndices?.length && !quiet) {
      this.pendingFollow = { docId: e.docId, rev: e.rev, indices: [...e.changedIndices] };
      this.maybeFollow(); // the poll may have applied this rev already
    }
    this.scheduleTick();
  }

  /** Fire the pending follow once the mirrored deck is exactly at its rev; drop it once superseded
   *  (a later rev's deck may have shifted the indices) or aimed at a doc we don't mirror. */
  private maybeFollow(): void {
    const f = this.pendingFollow;
    if (!f || this.lastDocId === null) return;
    if (f.docId !== this.lastDocId) {
      if (this.targetDocId !== null && this.targetDocId !== f.docId) this.pendingFollow = null;
      return;
    }
    if (this.lastRev < f.rev) return; // not pulled yet — the tick will call back
    this.pendingFollow = null;
    if (this.lastRev > f.rev) return;
    const indices = f.indices.filter((i) => Number.isInteger(i) && i >= 0 && i < this.lastSlideCount);
    if (indices.length) this.opts.onFollow?.({ docId: f.docId, rev: f.rev, indices });
  }

  async stop(): Promise<void> {
    this.closed = true;
    if (this.poll) {
      clearInterval(this.poll);
      this.poll = null;
    }
    try {
      await this.client.close();
    } catch {
      /* ignore */
    }
  }

  /** A tick hit a hard error (host gone, session dropped, sleep/wake). Stop polling + drop the
   *  connection so it can't hammer a dead loopback forever, and surface the error. The hook nulls
   *  its ref on 'error' so the next 開始 re-establishes a fresh session (never-silent recovery). */
  private failAndStop(detail: string): void {
    if (this.closed) return;
    this.closed = true;
    if (this.poll) {
      clearInterval(this.poll);
      this.poll = null;
    }
    void this.client.close().catch(() => {});
    this.opts.onStatus?.("error", detail);
  }

  private scheduleTick(): void {
    if (this.closed) return;
    void this.pump();
  }

  /** Serialize ticks; coalesce a burst of signals into a single trailing run (no overlap, no drop). */
  private pump(): Promise<void> {
    this.pending = true;
    return (this.running ??= this.pullAll());
  }
  private async pullAll(): Promise<void> {
    try {
      while (this.pending && !this.closed) {
        this.pending = false;
        await this.tick();
      }
    } finally {
      this.running = null; // in the same step as the last look at `pending`: a signal after it starts a new pull
    }
  }

  private async tick(): Promise<void> {
    if (this.closed || this.sending) return;
    let listed: { documents: DocSummary[]; activeDocId: string | null };
    try {
      listed = await this.client.callTool<{ documents: DocSummary[]; activeDocId: string | null }>("list_documents");
    } catch (e) {
      this.failAndStop(msg(e));
      return;
    }
    const docs = listed.documents ?? [];
    this.opts.onDocs?.(docs.map((d) => ({ ...d, unseen: d.rev > this.knownRev(d.docId) }))); // also while paused: a deck the AI just made must get its tab (#1010)
    if (this.mirrorPaused) return; // the active tab is local (no host doc) → never touch its content
    const pick = (id: string | null): DocSummary | undefined => (id ? docs.find((d) => d.docId === id) : undefined);
    const target = pick(this.targetDocId) ?? (this.pinned ? undefined : (pick(this.lastDocId) ?? docs[0]));
    if (!target) {
      // No doc open yet — waiting for the AI (or a seed) to mint one. Reset so the next doc applies.
      this.lastDocId = null;
      this.lastRev = -1;
      return;
    }
    this.targetDocId = target.docId;
    const sameDoc = this.lastDocId === target.docId;
    const templateRev = target.templateRev ?? 0;
    const seen = this.templateRevSeen.get(target.docId) ?? 0;
    const plan = { sameDoc, rev: target.rev, lastRev: this.lastRev, templateRev, templateRevSeen: seen, pullsTemplates: !!this.opts.onTemplate, forceDeckPull: this.forceDeckPull };
    const { skip, needDeck, needTemplate } = planPull(plan); // #616 template-only / D1 forced re-pull
    if (skip) return; // already at this rev
    const isInitial = !sameDoc; // first apply of this doc → caller uses 'silent'
    let deck: DeckIR | null = null;
    let tpl: ProjectedTemplate | undefined;
    try {
      if (needDeck) deck = await this.client.callTool<DeckIR | null>("get_deck", { docId: target.docId });
      if (needTemplate) tpl = await this.pullTemplate(target.docId, templateRev);
    } catch (e) {
      this.failAndStop(msg(e));
      return;
    }
    // The pull awaits are a window in which the GUI may have switched to a LOCAL tab (mirrorPaused),
    // re-targeted another doc, or stopped. A pull that started before that must NOT land now and clobber
    // the local/other tab — re-check here and drop it WITHOUT advancing lastRev (so a resume re-applies).
    if (this.closed || this.mirrorPaused || (this.targetDocId !== null && this.targetDocId !== target.docId)) return;
    this.lastDocId = target.docId;
    if (needDeck) {
      this.advance(target.docId, target.rev);
      this.forceDeckPull = false;
      this.lastSlideCount = deck?.slides.length ?? 0;
      this.opts.onDeck({ deck, rev: target.rev, docId: target.docId, title: target.title, isInitial });
    } else this.lastRev = Math.max(this.lastRev, target.rev); // same doc: the template-only rev is now applied
    if (tpl) {
      this.templateRevSeen.set(target.docId, templateRev);
      this.opts.onTemplate?.(tpl);
    }
    this.maybeFollow(); // after onDeck, so the GUI's jump lands on the freshly-applied deck
  }

  /** #616: the doc's current template, taken out of save_project's .scft (no extra read tool — 裁定). gui role → a read: host dirty untouched (#633). */
  private async pullTemplate(docId: string, rev: number): Promise<ProjectedTemplate> {
    const r = await this.client.callTool<{ dataBase64: string }>("save_project", { docId });
    const { template, meta } = await openProject(Uint8Array.from(atob(r.dataBase64), (c) => c.charCodeAt(0)));
    return { docId, rev, template, templateName: meta.templateName ?? "" };
  }
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
