/**
 * permitted-registry.ts — #1008 stage 2 (ADR-0047 D2/D3): the document registry as ONE AI connection sees it. The same
 * surface as DocRegistry, keyed by HANDLES: every lookup goes through DocAccess.authorize, and the entry it returns names
 * itself by the handle — so all tools keep their code, and the real docId reaches no AI. Nothing is listed: an AI knows
 * the documents it was given, never the others (not their titles, not how many there are).
 */
import { DocRegistry, type DocEntry, type DocListing } from "./host-core";
import type { Session } from "./session";
import { notShared, type Action, type Caller, type DocAccess } from "./doc-access";

const REAL = new WeakMap<DocEntry, DocEntry>();
/** The host's own entry behind a masked one (itself when it is not masked) — for the GUI's events, memos, changes, metrics. */
export const realEntryOf = (entry: DocEntry): DocEntry => REAL.get(entry) ?? entry;

function mask(entry: DocEntry, handle: string): DocEntry {
  const view = new Proxy(entry, { get: (t, k) => (k === "docId" ? handle : Reflect.get(t, k)), set: (t, k, v) => Reflect.set(t, k, v) });
  REAL.set(view, entry);
  return view;
}

export class PermittedRegistry extends DocRegistry {
  private readonly real: DocRegistry;
  private readonly access: DocAccess;
  private readonly who: () => Caller;

  constructor(real: DocRegistry, access: DocAccess, who: () => Caller) {
    super();
    this.real = real;
    this.access = access;
    this.who = who;
  }

  /** What an AI makes is its own: the permission comes with it, no dialog. */
  override create(session: Session, title: string, shared: boolean): DocEntry {
    return this.given(this.real.create(session, title, shared).docId);
  }
  /** The entry of a document the human just handed over (share code / [許可]), under a fresh handle. */
  given(docId: string): DocEntry {
    const entry = this.real.get(docId);
    return mask(entry, this.access.grant(docId, this.who()));
  }
  override has(handle: string): boolean {
    try {
      return this.real.has(this.realDocId(handle));
    } catch {
      return false;
    }
  }
  override get(handle: string): DocEntry {
    return this.lookup(handle, "read");
  }
  override forEdit(handle: string): DocEntry {
    return this.lookup(handle, "edit");
  }
  override realDocId(handle: string): string {
    return this.access.authorize(handle, this.who(), "read").docId;
  }
  override mayTouch(docId: string): boolean {
    return this.access.mayTouch(docId, this.who());
  }
  override assertOpen(entry: DocEntry): void {
    if (!this.real.has(realEntryOf(entry).docId)) throw notShared();
  }
  /** close_document of an AI: only its own permission goes; the document stays with the human (ADR-0047 D9). */
  override remove(handle: string): void {
    this.access.giveBack(handle, this.who());
  }
  override get size(): number {
    return 0;
  }
  override soleDocId(): string | null {
    return null;
  }
  override list(): DocListing[] {
    return [];
  }

  private lookup(handle: string, action: Action): DocEntry {
    const p = this.access.authorize(handle, this.who(), action);
    if (!this.real.has(p.docId)) throw notShared();
    return mask(this.real.get(p.docId), handle);
  }
}
