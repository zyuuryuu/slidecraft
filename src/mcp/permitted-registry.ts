/**
 * permitted-registry.ts — #1008 stage 2 (ADR-0047 D2/D3): the document registry as ONE AI connection sees it. The same
 * surface as DocRegistry, keyed by HANDLES: every lookup goes through DocAccess.authorize, and the entry it returns names
 * itself by the handle — so all tools keep their code, and the real docId reaches no AI. Nothing is listed: an AI knows
 * the documents it was given, never the others (not their titles, not how many there are).
 */
import { DocRegistry, type DocEntry, type DocListing } from "./host-core";
import type { DocNaming } from "./doc-naming";
import type { Session } from "./session";
import { notShared, type Action, type Caller, type DocAccess } from "./doc-access";
import { mask, realEntryOf } from "./entry-mask";
import { noteShown } from "./slide-views";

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
  override create(session: Session, title: string, shared: boolean, naming?: DocNaming): DocEntry {
    return this.given(this.real.create(session, title, shared, naming).docId);
  }
  /** The entry of a document the human just handed over (share code / [許可]), under a fresh handle. */
  given(docId: string): DocEntry {
    this.real.get(docId); // never-silent: gone meanwhile → no permission is made
    return this.first(this.access.grant(docId, this.who()));
  }
  /** The entry behind a handle just issued: the conversation starts from the deck as it is now (slide-views.ts). */
  first(handle: string): DocEntry {
    const entry = this.get(handle);
    noteShown(entry, "all");
    return entry;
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
    return mask(this.real.get(p.docId), handle, p);
  }
}
