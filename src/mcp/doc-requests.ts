/**
 * doc-requests.ts — #1008 stage 2 (ADR-0047 D2/D9): an AI asks the human for a document, and the human picks which one.
 * PURE state. What the AI learns before [許可] is nothing: not which documents are open, not even whether there is one.
 *
 * One call waits a while, then answers `document-request-pending` with a requestId (many AI apps cut long calls); the
 * dialog stays, and calling again with the requestId collects the answer — once, by the same app. Against nagging: one
 * request per connection, three in total, and after a denial that app cannot open a dialog for a minute.
 */
import { randomBytes } from "crypto";
import type { Caller } from "./doc-access";
import { GuardError } from "./guard-errors";

export const REQUEST_TTL_MS = 5 * 60_000;
export const ANSWER_TTL_MS = 10 * 60_000;
export const DENIAL_COOLDOWN_MS = 60_000;
export const MAX_REQUESTS = 3;
const REASON_MAX = 120;

export interface DocRequestView {
  requestId: string;
  app: string;
  /** written by the AI — show it as such */
  reason?: string;
}
interface Request extends DocRequestView {
  conn: string;
  expiresAt: number;
  /** undefined = the human has not answered yet */
  docId?: string;
  wake: Set<() => void>;
}

const denied = (): GuardError =>
  new GuardError("利用者は、この依頼に資料を渡しませんでした。利用者から頼まれない限り、もう一度求めないでください。新しい資料は new_project か use_template で作れます。", "document-access-denied");
const busy = (): GuardError =>
  new GuardError("前の依頼が、まだ SlideCraft の画面で利用者の返事を待っています。返事の後にやり直してください（自分の依頼なら requestId を付けて呼ぶ）。", "document-request-pending");
const pending = (requestId: string): GuardError =>
  new GuardError(`SlideCraft の画面で、利用者が渡す資料を選ぶのを待っています。利用者にそう伝え、返事があったら request_document を requestId:"${requestId}" で呼んでください。`, "document-request-pending");

/** The AI's words as one short line of plain text (no control or direction characters that could dress up the dialog). */
const plain = (s: string | undefined): string | undefined => s?.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, REASON_MAX) || undefined;

export class DocRequests {
  private readonly requests = new Map<string, Request>();
  private readonly preGrants = new Map<string, { docId: string; expiresAt: number }>(); // conn → document
  private readonly coolUntil = new Map<string, number>(); // app → when it may ask again
  private readonly now: () => number;
  private readonly onChange: () => void;

  constructor({ now = Date.now, onChange = () => {} }: { now?: () => number; onChange?: () => void } = {}) {
    this.now = now;
    this.onChange = onChange;
  }

  /** The (real) docId the human chose. Throws a GuardError when there is none (yet). */
  async ask(who: Caller, a: { reason?: string; requestId?: string }, waitMs: number): Promise<string> {
    this.expire();
    const req = a.requestId === undefined ? this.open(who, a.reason) : this.requests.get(a.requestId);
    if (typeof req === "string") return req;
    if (!req || req.app !== who.app) throw denied();
    if (req.docId === undefined) await this.settled(req, waitMs);
    if (req.docId === undefined) throw this.requests.has(req.requestId) ? pending(req.requestId) : denied();
    if (!this.requests.delete(req.requestId)) throw denied(); // collected by a parallel call, or the document is gone
    return req.docId;
  }

  /** The human's answer: a document, or null = no. False = nobody waits for it any more. */
  decide(requestId: string, docId: string | null): boolean {
    this.expire();
    const req = this.requests.get(requestId);
    if (!req || req.docId !== undefined) return false;
    if (docId === null) {
      this.coolUntil.set(req.app, this.now() + DENIAL_COOLDOWN_MS);
      this.end(req);
    } else {
      req.docId = docId;
      req.expiresAt = this.now() + ANSWER_TTL_MS;
      for (const w of req.wake) w();
    }
    this.onChange();
    return true;
  }

  /** The human allowed the app AND a document in one dialog: that connection's next request gets it without another. */
  preGrant(docId: string, conn: string): void {
    this.preGrants.set(conn, { docId, expiresAt: this.now() + ANSWER_TTL_MS });
    this.onChange();
  }

  /** Answers not collected yet for the document. */
  reserved(docId: string): number {
    this.expire();
    return [...this.requests.values(), ...this.preGrants.values()].filter((r) => r.docId === docId).length;
  }

  view(): DocRequestView[] {
    this.expire();
    return [...this.requests.values()].filter((r) => r.docId === undefined).map(({ requestId, app, reason }) => ({ requestId, app, ...(reason ? { reason } : {}) }));
  }

  dropApp(app: string): void {
    this.dropWhere((r) => r.app === app);
  }
  dropConn(conn: string): void {
    this.preGrants.delete(conn);
  }
  dropDoc(docId: string): void {
    for (const [k, g] of this.preGrants) if (g.docId === docId) this.preGrants.delete(k);
    this.dropWhere((r) => r.docId === docId);
  }

  /** A new request, or the document already set aside for this connection. */
  private open(who: Caller, reason: string | undefined): Request | string {
    const ready = this.preGrants.get(who.conn);
    if (ready) {
      this.preGrants.delete(who.conn);
      return ready.docId;
    }
    if ((this.coolUntil.get(who.app) ?? 0) > this.now()) throw denied();
    const waiting = [...this.requests.values()].filter((r) => r.docId === undefined);
    if (waiting.length >= MAX_REQUESTS || waiting.some((r) => r.conn === who.conn)) throw busy();
    const req: Request = { requestId: randomBytes(16).toString("base64url"), app: who.app, conn: who.conn, reason: plain(reason), expiresAt: this.now() + REQUEST_TTL_MS, wake: new Set() };
    this.requests.set(req.requestId, req);
    this.onChange();
    return req;
  }

  private settled(req: Request, waitMs: number): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        req.wake.delete(done);
        resolve();
      };
      const timer = setTimeout(done, waitMs);
      req.wake.add(done);
    });
  }

  private end(req: Request): void {
    this.requests.delete(req.requestId);
    for (const w of [...req.wake]) w();
  }

  private dropWhere(which: (r: Request) => boolean): void {
    const gone = [...this.requests.values()].filter(which);
    for (const r of gone) this.end(r);
    if (gone.length) this.onChange();
  }

  private expire(): void {
    const t = this.now();
    for (const r of [...this.requests.values()]) if (r.expiresAt <= t) this.end(r);
    for (const [k, g] of this.preGrants) if (g.expiresAt <= t) this.preGrants.delete(k);
  }
}
