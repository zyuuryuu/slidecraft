/**
 * doc-access.ts — #1008 stage 2 (ADR-0047 D2/D3): who may touch which document, decided in ONE place. PURE.
 *
 * A permission is `{who, which document, what}` and is named by a HANDLE (MCP "state handle"): the AI passes it where a
 * docId goes. Holding a handle is not enough — every use is checked against the approved app it was issued to, its expiry
 * and the action. Conversations of one app are kept apart only by not knowing each other's handles. Handles and share codes
 * are kept as hashes, so neither the view, a log nor a dump of this object can hand one out.
 *
 * A SHARE CODE (「AI に共有」) is how the human hands a document over first: one use, 10 minutes, and only through an
 * approved app's connection. What an AI asks for by itself is doc-requests.ts.
 */
import { createHash, randomBytes } from "crypto";
import { GuardError } from "./guard-errors";

export type Action = "read" | "edit";
/** Who acts: one local owner today, a signed-in user later (ADR-0047 D7); the approved app (its grant); its connection. */
export interface Caller {
  user: "local";
  app: string;
  conn: string;
  /** the app's name, as the human allowed it (for the lists on screen) */
  name?: string;
}
export interface Permission {
  /** names the permission for the human's list — NOT the handle */
  id: string;
  docId: string;
  user: Caller["user"];
  app: string;
  name?: string;
  /** 1, 2, … among the permissions this app name was given for the document — tells two conversations apart on screen */
  no: number;
  actions: readonly Action[];
  issuedAt: number;
  lastUsedAt: number;
  /** two connections use the handle in turns: it reached a second conversation (ADR-0047 D9). Starting the app again does
   *  not count — the old connection never comes back. */
  twoUsers: boolean;
}
interface Held extends Permission {
  conn: string;
  before: Set<string>; // connections that used it earlier
}
const nameKey = (docId: string, app: string, name: string | undefined): string => JSON.stringify([docId, name ?? app]);

export const PERMISSION_IDLE_MS = 24 * 60 * 60_000;
export const SHARE_CODE_TTL_MS = 10 * 60_000;

/** One answer for every reason (never issued, another app's, expired, taken back): do not let an AI probe what exists. */
export const notShared = (): GuardError =>
  new GuardError("この docId では資料に触れません（許可が無い・期限が切れた・利用者が共有を終えた・SlideCraft が起動し直した、のどれか）。続けるには、利用者に SlideCraft の「AI に共有」で共有してもらうか、request_document で頼んでください。それまでの変更は利用者の手元に残っています。", "document-not-shared");
const badCode = (): GuardError =>
  new GuardError("この共有コードは使えません（期限は 10 分・1 回限り）。利用者にもう一度「AI に共有」を押してもらうか、共有コードなしの request_document で頼んでください。", "share-code-invalid");

const sha = (s: string): string => createHash("sha256").update(s).digest("base64url");

export class DocAccess {
  private readonly byHandle = new Map<string, Held>(); // sha(handle) → permission
  private readonly given = new Map<string, number>(); // document + app name → how many permissions so far
  private readonly codes = new Map<string, { docId: string; expiresAt: number }>(); // sha(code) → document
  private readonly now: () => number;
  private readonly onChange: () => void;

  constructor({ now = Date.now, onChange = () => {} }: { now?: () => number; onChange?: () => void } = {}) {
    this.now = now;
    this.onChange = onChange;
  }

  /** Issue a permission; the returned handle is shown once (to the AI) and never again. */
  grant(docId: string, who: Caller, actions: readonly Action[] = ["read", "edit"]): string {
    const handle = `doc_${randomBytes(32).toString("base64url")}`;
    const t = this.now();
    const key = nameKey(docId, who.app, who.name);
    const no = (this.given.get(key) ?? 0) + 1;
    this.given.set(key, no);
    this.byHandle.set(sha(handle), { id: randomBytes(12).toString("base64url"), docId, user: who.user, app: who.app, name: who.name, no, actions, issuedAt: t, lastUsedAt: t, twoUsers: false, conn: who.conn, before: new Set() });
    this.onChange();
    return handle;
  }

  /** THE decision: every path from an AI to a document asks this. A use extends the permission. */
  authorize(handle: string, who: Caller, action: Action): Permission {
    this.expire();
    const p = this.byHandle.get(sha(handle));
    if (!p || p.user !== who.user || p.app !== who.app || !p.actions.includes(action)) throw notShared();
    p.lastUsedAt = this.now();
    if (p.conn !== who.conn) {
      const back = !p.twoUsers && p.before.has(who.conn);
      p.before.add(p.conn);
      p.conn = who.conn;
      if (back) {
        p.twoUsers = true;
        this.onChange();
      }
    }
    return p;
  }

  /** What the human sees as the maker / holder: the app's name, with a number once it was given the document twice. */
  labelOf(p: Pick<Permission, "docId" | "app" | "name" | "no">): string | undefined {
    return p.name && ((this.given.get(nameKey(p.docId, p.app, p.name)) ?? 0) > 1 ? `${p.name} #${p.no}` : p.name);
  }

  /** Does this caller's app hold any permission for the (real) document? For things that name a document indirectly. */
  mayTouch(docId: string, who: Caller): boolean {
    this.expire();
    return [...this.byHandle.values()].some((p) => p.docId === docId && p.user === who.user && p.app === who.app);
  }

  /** An AI gives its own permission back (close_document). The document stays with the human. */
  giveBack(handle: string, who: Caller): void {
    this.authorize(handle, who, "read");
    this.byHandle.delete(sha(handle));
    this.onChange();
  }

  /** The human takes one permission back. */
  revoke(id: string): boolean {
    return this.drop((p) => p.id === id);
  }
  dropApp(app: string): boolean {
    return this.drop((p) => p.app === app);
  }
  dropDoc(docId: string): boolean {
    for (const [k, c] of this.codes) if (c.docId === docId) this.codes.delete(k);
    for (const k of this.given.keys()) if ((JSON.parse(k) as string[])[0] === docId) this.given.delete(k);
    return this.drop((p) => p.docId === docId);
  }

  createCode(docId: string): { code: string; expiresAt: number } {
    const code = `share_${randomBytes(16).toString("base64url")}`;
    const expiresAt = this.now() + SHARE_CODE_TTL_MS;
    this.codes.set(sha(code), { docId, expiresAt });
    this.onChange();
    return { code, expiresAt };
  }

  redeem(code: string, who: Caller): string {
    this.expire();
    const hit = this.codes.get(sha(code));
    if (!hit) throw badCode();
    this.codes.delete(sha(code));
    return this.grant(hit.docId, who);
  }

  /** Unused share codes for the document. */
  reserved(docId: string): number {
    this.expire();
    return [...this.codes.values()].filter((c) => c.docId === docId).length;
  }

  view(): Permission[] {
    this.expire();
    return [...this.byHandle.values()].map(({ id, docId, user, app, name, no, actions, issuedAt, lastUsedAt, twoUsers }) => ({ id, docId, user, app, name, no, actions, issuedAt, lastUsedAt, twoUsers }));
  }

  private drop(which: (p: Permission) => boolean): boolean {
    let any = false;
    for (const [k, p] of this.byHandle) if (which(p)) any = this.byHandle.delete(k) || any;
    if (any) this.onChange();
    return any;
  }

  private expire(): void {
    const t = this.now();
    for (const [k, p] of this.byHandle) if (t - p.lastUsedAt >= PERMISSION_IDLE_MS) this.byHandle.delete(k);
    for (const [k, c] of this.codes) if (c.expiresAt <= t) this.codes.delete(k);
  }
}
