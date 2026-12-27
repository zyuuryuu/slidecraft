/** doc-access.test.ts — #1008 段階 2（ADR-0047 D2/D3/D8/D9）: 資料ごとの許可・共有コード・AI からの依頼の状態遷移（純粋）。 */
import { describe, it, expect } from "vitest";
import { DocAccess, PERMISSION_IDLE_MS, SHARE_CODE_TTL_MS, type Caller } from "../src/mcp/doc-access";
import { DocRequests, REQUEST_TTL_MS, ANSWER_TTL_MS, DENIAL_COOLDOWN_MS } from "../src/mcp/doc-requests";
import { GuardError } from "../src/mcp/guard-errors";

const claude: Caller = { user: "local", app: "app-claude", conn: "c1" };
const claude2: Caller = { user: "local", app: "app-claude", conn: "c2" };
const codex: Caller = { user: "local", app: "app-codex", conn: "x1" };

const codeOf = (fn: () => unknown): string => {
  try { fn(); } catch (e) { return e instanceof GuardError ? e.code : `not a GuardError: ${String(e)}`; }
  return "allowed";
};
const clock = () => { let t = 1_000_000; return { now: () => t, pass: (ms: number) => { t += ms; } }; };

describe("DocAccess — 許可", () => {
  it("ハンドルは推測できない長さで、発行したアプリからだけ使える（接続が変わっても同じアプリなら使える）", () => {
    const a = new DocAccess();
    const h = a.grant("doc-1", claude);
    expect(h).toMatch(/^doc_[A-Za-z0-9_-]{43}$/);
    expect(a.authorize(h, claude, "read").docId).toBe("doc-1");
    expect(a.authorize(h, claude2, "edit").docId).toBe("doc-1");
    expect(codeOf(() => a.authorize(h, codex, "read"))).toBe("document-not-shared");
  });

  it("使えない理由を区別しない（存在しない・別アプリ・本当の docId・操作が許されていない）", () => {
    const a = new DocAccess();
    const h = a.grant("doc-1", claude, ["read"]);
    const msg = (fn: () => unknown): string => { try { fn(); return ""; } catch (e) { return (e as Error).message; } };
    const all = [() => a.authorize("doc_x", claude, "read"), () => a.authorize(h, codex, "read"), () => a.authorize("doc-1", claude, "read"), () => a.authorize(h, claude, "edit")].map(msg);
    expect(new Set(all).size).toBe(1);
    expect(all[0]).toContain("request_document");
    expect(all[0]).not.toContain("doc-1");
  });

  it("最後に使ってから 24 時間で切れる。使えば延びる", () => {
    const t = clock();
    const a = new DocAccess({ now: t.now });
    const h = a.grant("doc-1", claude);
    t.pass(PERMISSION_IDLE_MS - 1);
    a.authorize(h, claude, "read");
    t.pass(PERMISSION_IDLE_MS - 1);
    a.authorize(h, claude, "read");
    t.pass(PERMISSION_IDLE_MS);
    expect(codeOf(() => a.authorize(h, claude, "read"))).toBe("document-not-shared");
    expect(a.view()).toEqual([]);
  });

  it("1 件だけ・アプリごと・資料ごとに取り消せる", () => {
    const a = new DocAccess();
    const [h1, h2, h3] = [a.grant("doc-1", claude), a.grant("doc-2", claude), a.grant("doc-1", codex)];
    expect(a.revoke(a.view().find((p) => p.docId === "doc-2")!.id)).toBe(true);
    expect(codeOf(() => a.authorize(h2, claude, "read"))).toBe("document-not-shared");
    expect(codeOf(() => a.authorize(h1, claude, "read"))).toBe("allowed");
    a.dropApp("app-claude");
    expect(codeOf(() => a.authorize(h1, claude, "read"))).toBe("document-not-shared");
    expect(codeOf(() => a.authorize(h3, codex, "read"))).toBe("allowed");
    a.dropDoc("doc-1");
    expect(codeOf(() => a.authorize(h3, codex, "read"))).toBe("document-not-shared");
  });

  it("AI は自分の許可だけを返せる", () => {
    const a = new DocAccess();
    const h = a.grant("doc-1", claude);
    expect(codeOf(() => a.giveBack(h, codex))).toBe("document-not-shared");
    a.giveBack(h, claude);
    expect(a.view()).toEqual([]);
  });

  it("画面に出す一覧に、ハンドルも共有コードも入らない", () => {
    const a = new DocAccess();
    const h = a.grant("doc-1", claude);
    const { code } = a.createCode("doc-1");
    const s = JSON.stringify([a.view(), a.reserved("doc-1")]);
    expect(s).not.toContain(h);
    expect(s).not.toContain(code);
  });
});

describe("DocAccess — 共有コード", () => {
  it("1 回だけ使え、使ったアプリに許可が入る", () => {
    const a = new DocAccess();
    const { code } = a.createCode("doc-1");
    expect(code).toMatch(/^share_[A-Za-z0-9_-]{22}$/);
    expect(a.reserved("doc-1")).toBe(1);
    const h = a.redeem(code, claude);
    expect(a.authorize(h, claude, "edit").docId).toBe("doc-1");
    expect(a.reserved("doc-1")).toBe(0);
    expect(codeOf(() => a.redeem(code, claude))).toBe("share-code-invalid");
  });

  it("10 分で切れる。資料が閉じられたら使えない。理由は区別しない", () => {
    const t = clock();
    const a = new DocAccess({ now: t.now });
    const old = a.createCode("doc-1");
    expect(old.expiresAt).toBe(t.now() + SHARE_CODE_TTL_MS);
    t.pass(SHARE_CODE_TTL_MS);
    expect(a.reserved("doc-1")).toBe(0);
    expect(codeOf(() => a.redeem(old.code, claude))).toBe("share-code-invalid");
    const { code } = a.createCode("doc-1");
    a.dropDoc("doc-1");
    expect(codeOf(() => a.redeem(code, claude))).toBe("share-code-invalid");
    expect(codeOf(() => a.redeem("share_nope", claude))).toBe("share-code-invalid");
  });
});

describe("DocRequests — AI が頼む", () => {
  const make = () => {
    const t = clock();
    let changes = 0;
    const r = new DocRequests({ now: t.now, onChange: () => changes++ });
    return { r, t, changes: () => changes };
  };

  it("許可すると、頼んだ呼び出しが選ばれた資料を受け取る", async () => {
    const { r } = make();
    const p = r.ask(claude, { reason: "表紙を直す" }, 1000);
    const [q] = r.view();
    expect(q).toMatchObject({ app: "app-claude", reason: "表紙を直す" });
    r.decide(q.requestId, "doc-1");
    expect(await p).toBe("doc-1");
    expect(r.view()).toEqual([]);
    expect(r.reserved("doc-1")).toBe(0);
  });

  it("待ち時間が過ぎたら requestId を返し、同じ requestId で答えを受け取れる。答えは 1 回だけ・同じアプリだけ", async () => {
    const { r } = make();
    const e = await r.ask(claude, {}, 1).catch((x: GuardError) => x);
    expect(e).toMatchObject({ code: "document-request-pending" });
    const [q] = r.view();
    expect((e as GuardError).message).toContain(q.requestId);
    r.decide(q.requestId, "doc-1");
    expect(r.reserved("doc-1")).toBe(1); // まだ受け取っていない → 共有を終えない
    await expect(r.ask(codex, { requestId: q.requestId }, 1)).rejects.toMatchObject({ code: "document-access-denied" });
    expect(await r.ask(claude2, { requestId: q.requestId }, 1)).toBe("doc-1");
    await expect(r.ask(claude, { requestId: q.requestId }, 1)).rejects.toMatchObject({ code: "document-access-denied" });
  });

  it("同じ接続からの依頼は同時に 1 件。2 件目に 1 件目の requestId を教えない（別の会話かもしれない）", async () => {
    const { r } = make();
    void r.ask(claude, {}, 1000).catch(() => {});
    const e = await r.ask(claude, {}, 1000).catch((x: GuardError) => x);
    expect(e).toMatchObject({ code: "document-request-pending" });
    expect((e as GuardError).message).not.toContain(r.view()[0].requestId);
    expect(r.view()).toHaveLength(1);
  });

  it("断ると、そのアプリは 1 分間ダイアログを出せない。別のアプリは出せる", async () => {
    const { r, t } = make();
    const p = r.ask(claude, {}, 1000).catch((x: GuardError) => x);
    r.decide(r.view()[0].requestId, null);
    expect(await p).toMatchObject({ code: "document-access-denied" });
    await expect(r.ask(claude2, {}, 1)).rejects.toMatchObject({ code: "document-access-denied" });
    expect(r.view()).toEqual([]);
    void r.ask(codex, {}, 1000).catch(() => {});
    expect(r.view()).toHaveLength(1);
    t.pass(DENIAL_COOLDOWN_MS);
    void r.ask(claude2, {}, 1000).catch(() => {});
    expect(r.view()).toHaveLength(2);
  });

  it("ダイアログは 5 分で消える。受け取られない許可は一定時間で捨てる", async () => {
    const { r, t } = make();
    void r.ask(claude, {}, 1).catch(() => {});
    const id = r.view()[0].requestId;
    t.pass(REQUEST_TTL_MS);
    expect(r.view()).toEqual([]);
    expect(r.decide(id, "doc-1")).toBe(false);
    void r.ask(codex, {}, 1).catch(() => {});
    const id2 = r.view()[0].requestId;
    r.decide(id2, "doc-2");
    t.pass(ANSWER_TTL_MS);
    expect(r.reserved("doc-2")).toBe(0);
    await expect(r.ask(codex, { requestId: id2 }, 1)).rejects.toMatchObject({ code: "document-access-denied" });
  });

  it("理由は長さを切った 1 行の文字として渡す", () => {
    const { r } = make();
    void r.ask(claude, { reason: `a\n\u202Eb${"x".repeat(500)}` }, 1).catch(() => {});
    const { reason } = r.view()[0];
    expect(reason!.length).toBeLessThanOrEqual(120);
    expect(reason).not.toMatch(/[\n\u202E]/);
  });

  it("アプリの許可と一緒に渡した資料は、その接続の次の依頼だけが、1 回受け取る", async () => {
    const { r } = make();
    r.preGrant("doc-1", "c1");
    expect(r.reserved("doc-1")).toBe(1);
    void r.ask(claude2, {}, 1).catch(() => {});
    expect(r.view()).toHaveLength(1); // 別の接続はふつうに頼む
    expect(await r.ask(claude, {}, 1)).toBe("doc-1");
    expect(r.reserved("doc-1")).toBe(0);
  });

  it("アプリの許可が消えたら依頼も消え、接続が切れたら先渡しも消える。資料が閉じたら受け取れない", async () => {
    const { r } = make();
    const p = r.ask(claude, {}, 1000).catch((x: GuardError) => x);
    r.dropApp("app-claude");
    expect(await p).toMatchObject({ code: "document-access-denied" });
    expect(r.view()).toEqual([]);
    r.preGrant("doc-1", "c1");
    r.dropDoc("doc-1");
    expect(r.reserved("doc-1")).toBe(0);
    r.preGrant("doc-1", "c1");
    r.dropConn("c1");
    expect(r.reserved("doc-1")).toBe(0);
  });
});
