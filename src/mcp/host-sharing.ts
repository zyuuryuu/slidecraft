/**
 * host-sharing.ts — #1008 stage 2 (ADR-0047 D2–D5): the collab host's wiring of document permissions. It ties the
 * approved app of a connection (host-approval) to what that app may touch (doc-access), and to what it is asking for
 * (doc-requests). One per host launch; nothing here is persisted — a restart ends every permission.
 */
import type { ApprovalBook } from "./host-approval";
import type { DocEntry, DocRegistry } from "./host-core";
import { DocAccess, type Caller, type Permission } from "./doc-access";
import { DocRequests } from "./doc-requests";
import { PermittedRegistry } from "./permitted-registry";

/** The app behind a permission or a request, as the human knows it from the approval dialog. */
interface AppView {
  /** the app's grant key (as in ApprovalView.grants) */
  app: string;
  name: string;
  version: string;
}
export interface PermissionView extends AppView {
  id: string;
  docId: string;
  issuedAt: number;
  lastUsedAt: number;
  /** the app's name, numbered when it was given this document more than once */
  label: string;
  twoUsers: boolean;
}
export interface SharingView {
  /** documents on the host: who may touch each, and how many codes / answers still wait to be picked up. Both empty =
   *  nobody can reach it → the GUI takes it back (ADR-0047 D2). */
  documents: { docId: string; permissions: PermissionView[]; reserved: number }[];
  requests: (AppView & { requestId: string; reason?: string })[];
}

/** The GUI's port (GUI-only tools, sharing-tools.ts). No handle ever leaves through it. */
export interface SharingPort {
  view(): SharingView;
  decide(requestId: string, docId: string | null): boolean;
  createCode(docId: string): { code: string; expiresAt: number };
  revoke(permissionId: string): boolean;
  /** Can anyone still reach the document (a permission, or a code / answer not picked up yet)? */
  inUse(docId: string): boolean;
  /** The maker of a change, as shown in the lists (doc-access.ts labelOf). */
  labelOf(p: Pick<Permission, "docId" | "app" | "name" | "no">): string | undefined;
  /** #727 dialog 「開いている『…』も使えるようにする」: called BEFORE the app itself is allowed. */
  preGrant(approvalRequestId: string, docId: string): void;
}

export interface DocumentAsk {
  shareCode?: string;
  reason?: string;
  requestId?: string;
}

export class HostSharing implements SharingPort {
  private readonly access: DocAccess;
  private readonly requests: DocRequests;
  private readonly registry: DocRegistry;
  private readonly book: () => ApprovalBook;
  private readonly waitMs: number;

  constructor(o: { registry: DocRegistry; book: () => ApprovalBook; waitMs: number; onChange: () => void }) {
    this.registry = o.registry;
    this.book = o.book;
    this.waitMs = o.waitMs;
    this.access = new DocAccess({ onChange: o.onChange });
    this.requests = new DocRequests({ onChange: o.onChange });
  }

  /** The registry one AI connection works through (its key: session id or attach handle — the approval key). */
  forConnection(connKey: () => string | undefined): { registry: PermittedRegistry; requestDocument: (a: DocumentAsk) => Promise<DocEntry> } {
    const who = (): Caller => {
      const conn = connKey() ?? "-";
      const app = this.book().grantKeyOf(conn);
      return { user: "local", app: app ?? `conn:${conn}`, conn, name: this.book().view().grants.find((g) => g.key === app)?.name };
    };
    const registry = new PermittedRegistry(this.registry, this.access, who);
    const requestDocument = async (a: DocumentAsk): Promise<DocEntry> => {
      if (a.shareCode !== undefined) return registry.first(this.access.redeem(a.shareCode, who()));
      const docId = await this.requests.ask(who(), { reason: a.reason, requestId: a.requestId }, this.waitMs);
      return registry.given(docId);
    };
    return { registry, requestDocument };
  }

  view(): SharingView {
    const grants = new Map(this.book().view().grants.map((g) => [g.key, g]));
    const appOf = (app: string): AppView => ({ app, name: grants.get(app)?.name ?? "?", version: grants.get(app)?.version ?? "" });
    const all = this.access.view();
    return {
      documents: this.registry.list().map(({ docId }) => ({
        docId,
        permissions: all.filter((p) => p.docId === docId).map((p) => ({ ...appOf(p.app), id: p.id, docId, issuedAt: p.issuedAt, lastUsedAt: p.lastUsedAt, label: this.access.labelOf(p) ?? appOf(p.app).name, twoUsers: p.twoUsers })),
        reserved: this.access.reserved(docId) + this.requests.reserved(docId),
      })),
      requests: this.requests.view().map((r) => ({ ...appOf(r.app), requestId: r.requestId, ...(r.reason ? { reason: r.reason } : {}) })),
    };
  }

  decide(requestId: string, docId: string | null): boolean {
    if (docId !== null) this.registry.get(docId); // never-silent: an unknown document throws
    return this.requests.decide(requestId, docId);
  }
  createCode(docId: string): { code: string; expiresAt: number } {
    this.registry.get(docId);
    return this.access.createCode(docId);
  }
  revoke(permissionId: string): boolean {
    return this.access.revoke(permissionId);
  }
  inUse(docId: string): boolean {
    return this.view().documents.some((d) => d.docId === docId && (d.permissions.length > 0 || d.reserved > 0));
  }
  labelOf(p: Pick<Permission, "docId" | "app" | "name" | "no">): string | undefined {
    return this.access.labelOf(p);
  }
  preGrant(approvalRequestId: string, docId: string): void {
    this.registry.get(docId);
    const conn = this.book().firstConnOf(approvalRequestId);
    if (conn) this.requests.preGrant(docId, conn);
  }

  /** The app's approval ended (revoked / its HTTP session closed) → everything it was given ends too. */
  dropApp(app: string): void {
    this.access.dropApp(app);
    this.requests.dropApp(app);
  }
  dropConn(conn: string): void {
    this.requests.dropConn(conn);
    this.dropApp(`conn:${conn}`);
  }
  dropDoc(docId: string): void {
    this.access.dropDoc(docId);
    this.requests.dropDoc(docId);
  }
}
