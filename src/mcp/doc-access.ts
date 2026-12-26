/**
 * doc-access.ts — ADR-0047 D2 (design spike): who may touch which document, decided in ONE place.
 * A permission has its own handle, which the AI passes where a docId goes. The real docId never reaches an AI, so a
 * conversation can only touch what it was given — even when several conversations share one connection. PURE.
 */
import { randomBytes, randomUUID } from "crypto";
import { DocRegistry, type DocEntry, type DocListing } from "./host-core";
import type { Session } from "./session";
import { GuardError } from "./guard-errors";

export interface Principal {
  /** who is at the desk: one local owner today, a signed-in user later */
  user: "local";
  /** the approved AI app (approval pair) this call came through */
  app: string;
}
export type Action = "read" | "edit";
export interface Permission { handle: string; docId: string; principal: Principal; actions: readonly Action[]; seq: number }
export interface DocRequest { requestId: string; app: string; reason?: string; settle: (docId: string | null) => void }

const refuse = (): GuardError => new GuardError("この資料番号は使えません（許可が取り消された・共有が終わった・SlideCraft が起動し直した）。利用者に頼まれた資料なら request_document で許可を求めてください。", "document-not-shared");

export class DocAccess {
  private readonly byHandle = new Map<string, Permission>();
  readonly requests = new Map<string, DocRequest>();
  private seq = 0;

  grant(docId: string, principal: Principal, actions: readonly Action[] = ["read", "edit"]): Permission {
    const p: Permission = { handle: `doc-${randomBytes(18).toString("base64url")}`, docId, principal, actions, seq: ++this.seq };
    this.byHandle.set(p.handle, p);
    return p;
  }
  /** THE decision. Every AI path to a document asks this. */
  authorize(handle: string, who: Principal, action: Action): Permission {
    const p = this.byHandle.get(handle);
    if (!p || p.principal.user !== who.user || p.principal.app !== who.app || !p.actions.includes(action)) throw refuse();
    return p;
  }
  revoke(handle: string): boolean { return this.byHandle.delete(handle); }
  permissionsOf(docId: string): Permission[] { return [...this.byHandle.values()].filter((p) => p.docId === docId); }
  request(app: string, reason: string | undefined, waitMs: number): Promise<string | null> {
    return new Promise((resolve) => {
      const requestId = randomUUID();
      const done = (docId: string | null): void => { clearTimeout(t); this.requests.delete(requestId); resolve(docId); };
      const t = setTimeout(() => done(null), waitMs);
      this.requests.set(requestId, { requestId, app, reason, settle: done });
    });
  }
}

/** The registry as ONE AI principal sees it: the same surface, keyed by handles. */
export class PermittedRegistry extends DocRegistry {
  private readonly real: DocRegistry;
  private readonly access: DocAccess;
  private readonly who: () => Principal;
  constructor(real: DocRegistry, access: DocAccess, who: () => Principal) { super(); this.real = real; this.access = access; this.who = who; }
  private mask(p: Permission): DocEntry {
    return new Proxy(this.real.get(p.docId), { get: (t, k) => (k === "docId" ? p.handle : Reflect.get(t, k)) });
  }
  override create(session: Session, title: string, shared: boolean): DocEntry {
    return this.mask(this.access.grant(this.real.create(session, title, shared).docId, this.who())); // its own work: no dialog
  }
  override has(handle: string): boolean { try { return this.real.has(this.access.authorize(handle, this.who(), "read").docId); } catch { return false; } }
  override get(handle: string): DocEntry { return this.mask(this.access.authorize(handle, this.who(), "edit")); }
  override remove(handle: string): void { this.real.remove(this.access.authorize(handle, this.who(), "edit").docId); }
  override list(): DocListing[] { return []; }
  realId(handle: string): string { return this.access.authorize(handle, this.who(), "read").docId; }
}
