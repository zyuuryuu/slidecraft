/**
 * host-core.ts — the multi-document registry + server-side undo for the P2 collaboration host.
 * PURE Node (no transport, no DOM): the sidecar (host.ts, P2.2) wires this to MCP, but the
 * logic here is independently unit-testable. The headless stdio baseline (cli.ts) never touches
 * this — it keeps its single Session.
 *
 * Model: ONE DocEntry per OPEN document, keyed by an EPHEMERAL docId (crypto.randomUUID — the
 * same scheme the GUI uses for tab ids; durable identity stays the .scft FILE). Each entry
 * carries its own deck Session, a forward-only `rev`, and a full undo HISTORY (shared
 * history-core reducer). Because BOTH AI tool calls and (relayed) human GUI edits commit through
 * `commitMutation`, there is ONE unified undo timeline per doc.
 */
import { randomUUID } from "crypto";
import type { Session } from "./session";
import { titleNow, type DocNaming } from "./doc-naming";
import type { DeckIR } from "../engine/slide-schema";
import { historyReducer, type HState } from "../shared/history-core";
import type { ApprovalPort } from "./host-approval";
import type { DocumentAsk, SharingPort } from "./host-sharing";
import type { FocusStore } from "./host-focus";
import { reshareSlides } from "../engine/slide-sharing";
import type { MemoStore } from "./host-memos";
import type { ChangeLog } from "./host-changes";
import { GuardError } from "./guard-errors";

export interface DocEntry {
  docId: string;
  session: Session;
  /** Monotonic, forward-only. Bumped on every committed mutation AND on undo/redo (which mint a
   *  NEW higher rev whose deck equals a past deck), so rev never goes backwards. */
  rev: number;
  /** #616: the rev at which the doc's TEMPLATE was last replaced (augment/adjust_template; 0 = the template it
   *  was minted with). A template-only change is a rev of its own (commitTemplateChange) so a polling GUI can
   *  tell "pull the template" from "pull the deck" without the push notification. */
  templateRev: number;
  /** Undo history; INVARIANT: history.present === session.deck after every host op. */
  history: HState<DeckIR | null>;
  title: string;
  /** #1303: `title` follows the first slide (doc-naming.ts). Absent = fixed. */
  naming?: DocNaming;
  /** On the host = shared with an AI (what each AI may touch is ADR-0047 D2's permission, not this flag). */
  shared: boolean;
}

const retitle = (e: DocEntry): void => void (e.naming && (e.title = titleNow(e.session, e.naming)));
function seedHistory(deck: DeckIR | null): HState<DeckIR | null> {
  return { past: [], present: deck, future: [], lastTs: 0 };
}

/** The per-connection + registry surface the MCP server needs in HOST (collab) mode. The host
 *  process (host.ts, P2.2) owns connection state (keyed on the MCP transport sessionId) and the
 *  server→client notifications; buildServer just consumes this. Absent in stdio mode, where the
 *  server keeps its single Session. */
export interface HostContext {
  registry: DocRegistry;
  /** The active docId for the connection making the current call (host keys on extra.sessionId). */
  active(extra: unknown): string | undefined;
  setActive(extra: unknown, docId: string): void;
  /** An AI connection of the collab host. Its `registry` is a PermittedRegistry (ADR-0047 D2): documents are named by the
   *  handles it was given, and a call that names none is refused. The GUI sees all. */
  sharedOnly: boolean;
  /** ADR-0051: the folder an AI's exports go to without --root (output-folder.ts). Set by the entry points only. */
  outputDir?: () => string;
  /** #633: this connection is the collab GUI (it presented the GUI-only token, #730). Its save_project is a READ (template
   *  pull / opening an AI doc as a tab — the human saves locally), so it never marks the host doc saved. */
  guiClient?: boolean;
  /** Solo (stdio) adapter marker (ADR-0033 D1): exactly ONE doc is ever open. open/new_project
   *  mint a fresh doc as usual, then the caller (server.ts's openInHost) sweeps any OTHER doc out of
   *  the registry so `soleDocId()` keeps resolving and resources/undo stay pinned to one doc. Absent
   *  (falsy) for the real collab host, where multiple docs coexist by design. */
  solo?: boolean;
  /** #907 (ADR-0045 D2): this context serves ONE request of the host's MCP 2026-07-28 leg — no connection state,
   *  so `active()` is the front doc (the doc the human is looking at) and the profile is collab-ai-modern. */
  stateless?: boolean;
  /** The template registry the AI can pick from (list_templates / use_template, S2 増分2). The
   *  registry actually LIVES in the webview (useMasterRegistry / master-store, Tauri fs); the sidecar
   *  is Node with no fs plugin, so the GUI PUSHES it over the protocol (register_templates) into this
   *  shared store — the same way it seeds the deck. Absent until a GUI has registered (or in a host
   *  that never wires it) → list/use degrade never-silently to a create_template hint. */
  templates?: TemplateStore;
  /** A deck-changing op committed on `entry` (its docId/rev are current) — the host fans out
   *  deckChanged to every connected client (incl. undo/redo, which mint a new rev). `opId` (when the
   *  caller supplied one) rides along on the notification so the ORIGINATOR can suppress its own echo
   *  (P2.5 round-trip); undo/redo and AI edits pass none → everyone re-pulls. `changedIndices` (#407)
   *  = changedIndicesOf(...) for this op; undefined when the granularity is unknown. */
  onMutated?(entry: DocEntry, tool: string, opId?: string, changedIndices?: number[]): void;
  /** #616: the doc's TEMPLATE was replaced (deck unchanged; commitTemplateChange already advanced rev) — the
   *  host fans out deckChanged{templateChanged:true} so the GUI pulls the new template. No-op in solo. */
  onTemplateChanged?(entry: DocEntry, tool: string): void;
  notifyOpened?(entry: DocEntry): void;
  notifyClosed?(docId: string): void;
  /** #727 (ADR-0040 D3): runs before EVERY tool call of this connection (tool-profiles' gate). Throws a
   *  GuardError (authorization-* / host-not-ready) to refuse; a returned string rides the result as `note`.
   *  Set only for AI connections of the collab host — the GUI and solo stdio are never gated. */
  admitCall?(extra: unknown): Promise<string | undefined>;
  /** #727: the GUI's port onto client approval + the seed handshake (GUI-only tools, approval-tools.ts). */
  approvals?: ApprovalPort;
  /** #1008 (ADR-0047 D2): the GUI's port onto document permissions (GUI-only tools, sharing-tools.ts). */
  sharing?: SharingPort;
  /** #1008: `request_document` of an AI connection — the entry it was given, under a fresh handle; or a GuardError. */
  requestDocument?(a: DocumentAsk): Promise<DocEntry>;
  /** #847 (ADR-0042 D3): the GUI's last reported selection, shared across connections (focus-tools.ts). Absent in solo. */
  focus?: FocusStore;
  /** #862 (ADR-0042 D3): request memos on slides, shared across connections (memo-tools.ts). The host re-anchors them in onMutated. Absent in solo. */
  memos?: MemoStore;
  /** ADR-0042 D4: the AI change list, recorded by the host in onMutated and read/reverted by the GUI (change-tools.ts). Absent in solo. */
  changes?: ChangeLog;
}

/** Metadata for one registered template, mirrored from the GUI's MasterEntry (bytes kept host-side,
 *  never handed to the AI — it references a template by id, not by carrying its base64). */
export interface TemplateInfo {
  id: string;
  name: string;
  builtin: boolean;
}

/** The host-side view of the GUI's master registry (S2 増分2). Populated by register_templates (a
 *  gui-role tool) and read by list_templates / use_template. */
export interface TemplateStore {
  /** Metadata only — the AI chooses by id/name, it never receives the bytes. */
  list(): TemplateInfo[];
  /** The registered template's .pptx bytes, or undefined for an unknown id (never a fake-empty). */
  getBytes(id: string): Uint8Array | undefined;
  /** REPLACE the whole set with the caller's registry — the GUI's list is the single truth, so a
   *  removed master drops out and re-registers stay idempotent. */
  register(items: { id: string; name: string; builtin: boolean; bytes: Uint8Array }[]): void;
}

/** In-memory TemplateStore owned by the collab host (host.ts) and shared across its connections.
 *  PURE Node — no transport/fs — so it is unit-testable and keeps the sidecar fs-plugin-free. */
export class MemTemplateStore implements TemplateStore {
  private items = new Map<string, { info: TemplateInfo; bytes: Uint8Array }>();

  register(items: { id: string; name: string; builtin: boolean; bytes: Uint8Array }[]): void {
    this.items.clear();
    for (const it of items) this.items.set(it.id, { info: { id: it.id, name: it.name, builtin: it.builtin }, bytes: it.bytes });
  }

  list(): TemplateInfo[] {
    return [...this.items.values()].map((v) => v.info);
  }

  getBytes(id: string): Uint8Array | undefined {
    return this.items.get(id)?.bytes;
  }
}

/** The single control plane's stdio adapter (ADR-0033 D1): wraps an already-created Session in a
 *  one-doc DocRegistry so `buildServer` can route stdio's mutations through the SAME commitMutation
 *  + undo history as the collab host, instead of a second (now-retired) direct-Session mutate path.
 *  `active()` has nothing to track (there is only ever one doc, resolved via `soleDocId()`), and
 *  there is no fan-out/notify — solo has no other connections to tell. Token-less, matching stdio's
 *  OS-user trust boundary (ADR-0007) — `solo` never touches host-security's loopback+token gate. */
export function createSoloHostContext(initialSession: Session): HostContext {
  const registry = new DocRegistry();
  registry.create(initialSession, "Untitled", true);
  return {
    registry,
    active: () => undefined,
    setActive: () => {},
    sharedOnly: false,
    solo: true,
  };
}

/** #728 (ADR-0040 D2): the doc that holds a deck, or null. The adapter reads THIS (not its own copy of the rule)
 *  to decide whether it may switch to a GUI host — it never switches while a solo deck is open (never-silent). */
export function openDeckDocId(registry: DocRegistry): string | null {
  for (const d of registry.list()) if (registry.get(d.docId).session.deck) return d.docId;
  return null;
}

/** close_document's rule, for every profile: an unsaved (dirty) doc needs `force` (never-silent). In SOLO the
 *  registry must keep exactly one doc (sole-doc resolution, resources), so a fresh empty one takes the closed
 *  doc's place — solo is back in its startup state (no deck), which lets the adapter switch (#728). */
export function closeDocument(host: HostContext, docId: string, force: boolean | undefined, freshSession: () => Session) {
  const e = host.registry.get(docId);
  if (host.sharedOnly) {
    host.registry.remove(docId); // PermittedRegistry: the permission only
    return { ok: true as const, closed: false as const, released: true as const, note: "この資料を使う許可を返しました。資料は利用者の SlideCraft に残っています。" };
  }
  if (e.session.dirty && !force) return { ok: false as const, closed: false as const, dirty: true as const };
  host.registry.remove(docId);
  if (host.solo) host.registry.create(freshSession(), "Untitled", true);
  host.notifyClosed?.(docId);
  return { ok: true as const, closed: true as const };
}

/** #1009 (ADR-0047 D2): THE document of a call that names none — the connection's own selection, else the only document
 *  open. An AI on the collab host always has to name it: "the only one" may belong to another conversation on the same
 *  connection. Every tool that takes an optional docId asks this. */
export function defaultDocId(host: HostContext, extra: unknown): string {
  if (host.sharedOnly) throw new GuardError("docId を指定してください（new_project・use_template・open_project・request_document の返り値の docId）。利用者が開いている資料を使うなら、先に request_document で許可をもらってください。", "document-not-selected");
  const id = host.active(extra) ?? host.registry.soleDocId();
  if (!id) throw new GuardError("ドキュメントが選択されていません（select_document か docId を指定してください）。", "document-not-selected");
  return id;
}

/** One list_documents row. `templateRev` (#616) is ADDITIVE. */
export interface DocListing {
  docId: string;
  title: string;
  slideCount: number;
  dirty: boolean;
  rev: number;
  templateRev: number;
  shared: boolean;
}

/** A live map of docId → DocEntry. Holds NO transport/connection state (that lives in host.ts). */
export class DocRegistry {
  private docs = new Map<string, DocEntry>();

  /** Mint a new entry around an already-loaded Session (its deck seeds the history). */
  create(session: Session, title: string, shared: boolean, naming?: DocNaming): DocEntry {
    const entry: DocEntry = { docId: randomUUID(), session, rev: 0, templateRev: 0, history: seedHistory(session.deck), title, shared, naming };
    this.docs.set(entry.docId, entry);
    return entry;
  }

  has(docId: string): boolean {
    return this.docs.has(docId);
  }

  /** Never-silent: a closed/unknown doc throws rather than returning a fake-empty deck. */
  get(docId: string): DocEntry {
    const e = this.docs.get(docId);
    if (!e) throw new Error(`ドキュメントが見つかりません（閉じられた可能性）: ${docId}`);
    return e;
  }

  // ── the seams PermittedRegistry (an AI's view) overrides; for the GUI and solo they add nothing ──
  /** The entry, for a change to it. */
  forEdit(docId: string): DocEntry {
    return this.get(docId);
  }
  /** The host's own docId behind the one this connection uses. */
  realDocId(docId: string): string {
    return this.get(docId).docId;
  }
  /** May this connection learn about / act on something that belongs to the (real) document? */
  mayTouch(docId: string): boolean {
    return this.has(docId);
  }
  /** #1012: the document left the host while a change to it was being made → say so, never "ok". */
  assertOpen(entry: DocEntry): void {
    this.get(entry.docId);
  }

  remove(docId: string): void {
    if (!this.docs.delete(docId)) throw new Error(`ドキュメントが見つかりません: ${docId}`);
  }

  get size(): number {
    return this.docs.size;
  }

  /** The sole doc's id when exactly one is open, else null — the fallback that lets a
   *  connection with no explicit/active doc (stdio, in-memory tests) still resolve. */
  soleDocId(): string | null {
    return this.docs.size === 1 ? this.docs.keys().next().value ?? null : null;
  }

  list(opts: { sharedOnly?: boolean } = {}): DocListing[] {
    return [...this.docs.values()].filter((e) => !opts.sharedOnly || e.shared).map(listingOf);
  }
}

export const listingOf = (e: DocEntry): DocListing => ({ docId: e.docId, title: e.title, slideCount: e.session.deck?.slides.length ?? 0, dirty: e.session.dirty, rev: e.rev, templateRev: e.templateRev, shared: e.shared });

/** Which slides a committed mutation changed, as 0-based indices into the POST-mutation deck (#407:
 *  lets a live GUI jump to + flash the AI's edit). ONE place for the tool → indices mapping; split
 *  reuses distill's own `changedSlides` (R8 — never re-derived). `[]` = known: no surviving slide
 *  changed (delete); `undefined` = granularity unknown (whole-deck replace, undo/redo, unknown tool) —
 *  omitted from the payload rather than faked. `index` is the tool's `index` argument, if any. */
export function changedIndicesOf(tool: string, index: number | undefined, result: unknown): number[] | undefined {
  const r = (result ?? {}) as { insertedIndex?: unknown; newIndex?: unknown; toIndex?: unknown; changedSlides?: unknown };
  const one = (v: unknown): number[] | undefined => (typeof v === "number" ? [v] : undefined);
  switch (tool) {
    case "set_slide_markdown":
    case "convert_bullets_to_table":
    case "set_slide_diagram":
    case "apply_design_intent":
      return one(index);
    case "insert_slide":
      return one(r.insertedIndex);
    case "duplicate_slide":
      return one(r.newIndex);
    case "move_slide":
      return one(r.toIndex);
    case "delete_slide":
      return [];
    case "split_overflowing_slides":
      return Array.isArray(r.changedSlides) ? [...(r.changedSlides as number[])] : undefined;
    default:
      return undefined;
  }
}

/** Who caused a deck change, from the host's view of the connection role (which bearer it presented, #730). */
export type ChangeOrigin = "ai" | "gui";

/** The deckChanged notification params. ADDITIVE over the original {docId, rev, opId} (#407): `origin`
 *  lets the GUI follow only AI edits (never yank the human's view on their own edit), and
 *  `changedIndices` is present only when known. #616: a template-only change carries `templateChanged:true`
 *  + `templateName` (ADDITIVE — the deck at this rev is unchanged; the GUI pulls the template instead). */
export function deckChangedPayload(
  entry: Pick<DocEntry, "docId" | "rev">,
  opId: string | undefined,
  origin: ChangeOrigin,
  changedIndices: number[] | undefined,
  template?: { templateName: string },
): Record<string, unknown> {
  return { docId: entry.docId, rev: entry.rev, opId, origin, ...(changedIndices ? { changedIndices } : {}), ...(template ? { templateChanged: true, templateName: template.templateName } : {}) };
}

export interface CommitResult {
  result: unknown;
  /** Whether the deck actually changed (false = the handler rejected with {ok:false}). */
  changed: boolean;
  rev: number;
}

/** Run a deck-MUTATING handler against an entry, then (only if it actually changed the deck)
 *  push the new deck onto the undo history and bump rev. A handler that reports it changed nothing —
 *  a never-silent reject ({ok:false}) OR a real no-op ({changed:false}, e.g. an identical
 *  set_slide_diagram write or a design intent whose ops all no-op'd) — must NOT push history / bump
 *  rev / fan out deckChanged (Theme 3 S3: kills the spurious collab echo + undo-history pollution that
 *  gating on {ok:false} alone let through). NOT used for new/open_project, which mint their own history. */
export async function commitMutation(entry: DocEntry, mutate: (s: Session) => unknown | Promise<unknown>): Promise<CommitResult> {
  const result = await mutate(entry.session);
  const r = result as { ok?: unknown; changed?: unknown };
  if (result && typeof result === "object" && (r.ok === false || r.changed === false)) {
    // A no-op handler ({changed:false}) may still have reassigned session.deck to a CONTENT-EQUAL new
    // object; re-sync it to history.present so the invariant (history.present === session.deck) holds
    // without a commit. Safe: every mutation's `changed` is content-based (afterMd/serialize/split), so
    // changed:false ⟺ content-unchanged — this discards a redundant object, never a real edit. A
    // {ok:false} reject never reassigned session.deck, so this is idempotent there.
    entry.session.deck = entry.history.present;
    return { result, changed: false, rev: entry.rev };
  }
  // #862: many handlers commit the zod-parsed (deep-cloned) deck, which gave EVERY slide a new ref even when only one
  // changed. Re-share content-equal slides with the previous deck so "the same slide" stays the same ref (request
  // memos, the AI change list, history sharing). Content is untouched — only equal slides get the old ref back.
  if (entry.session.deck) entry.session.deck = reshareSlides(entry.history.present, entry.session.deck);
  // history.present was the OLD deck (in sync pre-mutation); the handler swapped session.deck to
  // the NEW deck → push OLD onto past, present := NEW. Keeps history.present === session.deck.
  entry.history = historyReducer(entry.history, { type: "set", next: entry.session.deck, mode: "commit", ts: 0, coalesceMs: 0 });
  entry.rev += 1;
  retitle(entry);
  return { result, changed: true, rev: entry.rev };
}

/** #616: a template-only change (augment/adjust_template) already applied to `entry.session` — the deck is
 *  untouched, so NOTHING is pushed onto the undo history (undo would otherwise step over an empty entry), but
 *  rev still advances (forward-only: a stale expectedRev based on the old template is rejected) and
 *  templateRev records it. The caller applies this only when the handler reported `changed:true`. */
export function commitTemplateChange(entry: DocEntry): number {
  entry.rev += 1;
  entry.templateRev = entry.rev;
  return entry.rev;
}

export interface UndoResult {
  ok: boolean;
  rev: number;
  canUndo: boolean;
  canRedo: boolean;
  reason?: string;
}

/** Roll the doc's truth back one step: undo MINTS a new forward rev whose deck equals the prior
 *  deck (rev stays monotonic). Re-syncs session.deck to history.present. */
export function undoDoc(entry: DocEntry): UndoResult {
  if (entry.history.past.length === 0) {
    return { ok: false, rev: entry.rev, canUndo: false, canRedo: entry.history.future.length > 0, reason: "nothing-to-undo" };
  }
  entry.history = historyReducer(entry.history, { type: "undo" });
  entry.session.deck = entry.history.present;
  entry.session.dirty = true;
  entry.rev += 1;
  retitle(entry);
  return { ok: true, rev: entry.rev, canUndo: entry.history.past.length > 0, canRedo: entry.history.future.length > 0 };
}

/** Symmetric to undoDoc. */
export function redoDoc(entry: DocEntry): UndoResult {
  if (entry.history.future.length === 0) {
    return { ok: false, rev: entry.rev, canUndo: entry.history.past.length > 0, canRedo: false, reason: "nothing-to-redo" };
  }
  entry.history = historyReducer(entry.history, { type: "redo" });
  entry.session.deck = entry.history.present;
  entry.session.dirty = true;
  entry.rev += 1;
  retitle(entry);
  return { ok: true, rev: entry.rev, canUndo: entry.history.past.length > 0, canRedo: entry.history.future.length > 0 };
}
