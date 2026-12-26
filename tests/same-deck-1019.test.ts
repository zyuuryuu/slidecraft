/**
 * same-deck-1019.test.ts — #1019・#1011（ADR-0047 D4・D9 段階 3）を、本物の協働ホスト（HTTP）で確かめる。同じ資料を 2 つの
 * 会話（許可）と利用者が触るとき:
 *  - 知らない変更の上に書かない: 断り、今の一覧と中身を返し、それを見た後は書ける。ほかのスライドの変更では断らない。
 *  - undo / redo は自分の変更にだけ効く。利用者はどれでも戻せる。
 *  - 変更の一覧は会話ごとに分かれ、名前が付く。
 *  - 1 つのハンドルを 2 つの接続が交互に使うと印が付く。
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createCollabHost, type CollabHost } from "../src/mcp/host";
import { CollabClient } from "../src/ipc/collab-client";
import { DocAccess, type Caller } from "../src/mcp/doc-access";
import type { ChangeView } from "../src/mcp/host-changes";
import type { SharingView } from "../src/mcp/host-sharing";
import type { ApprovalView } from "../src/mcp/host-approval";
import { TOOL_PROFILES, annotationsOf } from "../src/mcp/tool-profiles";
import { hostDocId, shareWithAi } from "./helpers/shared-docs";

type Json = Record<string, unknown>;
let templateBase64: string;
beforeAll(() => void (templateBase64 = readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")).toString("base64")));

let host: CollabHost;
let gui: CollabClient, ai: CollabClient;
let real: string, a: string, b: string; // GUI の docId と、2 つの会話のハンドル
const clients: CollabClient[] = [];
const connect = async (token: string, as?: "direct-ai"): Promise<CollabClient> => {
  const c = new CollabClient({ url: host.url, token, ...(as ? { as } : {}) } as ConstructorParameters<typeof CollabClient>[0]);
  await c.connect();
  clients.push(c);
  return c;
};
/** 断りも値として受け取る。 */
const call = async (c: CollabClient, name: string, args: Json): Promise<Json> => {
  try {
    const v = await c.callTool<Json | string>(name, args);
    return typeof v === "string" ? { text: v } : v;
  } catch (e) {
    return { ok: false, code: (e as { code?: string }).code, error: (e as Error).message };
  }
};
const titles = () => host.registry.get(real).session.deck!.slides.map((s) => s.placeholders.map((p) => JSON.stringify(p)).join("").match(/(表紙|市場|計画|費用|[AB人]の[^"]*)/)?.[0]);
const changes = async () => (await gui.callTool<{ changes: ChangeView[] }>("list_ai_changes", { docId: real })).changes;
const put = (docId: string, index: number, title: string, c = ai) => call(c, "set_slide_markdown", { docId, index, markdown: `# ${title}\n\n- 本文` });

beforeAll(async () => {
  host = await createCollabHost({ port: 0, hostJsonPath: null, seedWaitMs: 50 });
  gui = await connect(host.guiToken);
  ai = await connect(host.token, "direct-ai");
  const first = ai.callTool("list_templates");
  for (let i = 0; ; i++) {
    const p = (await gui.callTool<ApprovalView>("list_client_approvals")).pending[0];
    if (p) { await gui.callTool("decide_client_approval", { requestId: p.requestId, decision: "allow" }); break; }
    if (i > 100) throw new Error("no request");
    await new Promise((r) => setTimeout(r, 20));
  }
  await first;
});
beforeEach(async () => {
  await gui.callTool("new_project", { templateBase64, markdown: "# 表紙\n\n---\n\n# 市場\n\n- a\n\n---\n\n# 計画\n\n- b\n\n---\n\n# 費用\n\n- c" });
  real = hostDocId(host);
  a = await shareWithAi(gui, ai, real);
  b = await shareWithAi(gui, ai, real);
});
afterAll(async () => {
  for (const c of clients.splice(0).reverse()) await c.close().catch(() => {});
  await host.close();
});

describe("知らない変更の上に書かない", () => {
  it("#1019 の再現: A が 2 枚目を消した後の、B の古い番号での書き込みを断る。今の一覧と中身が返り、次は書ける", async () => {
    expect(await call(ai, "delete_slide", { docId: a, index: 1 })).toMatchObject({ ok: true });
    const r = await put(b, 1, "Bの市場");
    expect(r).toMatchObject({ ok: false, code: "slide-changed" });
    expect((r.slides as { title: string }[]).map((s) => s.title)).toEqual(["表紙", "計画", "費用"]);
    expect(r.changed).toEqual([{ index: 1, markdown: expect.stringContaining("計画") }]);
    expect(titles()).toEqual(["表紙", "計画", "費用"]); // 変わっていない
    expect(await put(b, 1, "Bの計画")).toMatchObject({ ok: true });
    expect(await put(b, 2, "Bの費用")).toMatchObject({ ok: true }); // 動いただけで中身を知っているスライドは、一覧を見た後なら書ける
    expect(titles()).toEqual(["表紙", "Bの計画", "Bの費用"]);
  });

  it("別のスライドの変更では断らない。同じスライドは、読み直せば書ける。削除・移動・挿入・複製も同じ", async () => {
    await put(a, 2, "Aの計画");
    expect(await put(b, 3, "Bの費用")).toMatchObject({ ok: true });
    for (const [tool, args] of [["delete_slide", { index: 2 }], ["move_slide", { fromIndex: 2, toIndex: 0 }], ["insert_slide", { index: 2, markdown: "# x" }], ["duplicate_slide", { index: 2 }], ["set_slide_markdown", { index: 2, markdown: "# x" }]] as const) {
      await put(a, 2, `Aの計画 ${tool}`); // その都度、知らない変更にする
      expect(await call(ai, tool, { docId: b, ...args }), tool).toMatchObject({ ok: false, code: "slide-changed" });
    }
    await put(a, 2, "Aの最後");
    await call(ai, "get_slide", { docId: b, index: 2 });
    expect(await put(b, 2, "Bの計画")).toMatchObject({ ok: true });
    expect(titles()).toEqual(["表紙", "市場", "Bの計画", "Bの費用"]);
  });

  it("利用者の変更も同じ。資料全体の置き換えは、1 枚でも知らない変更があれば断り、知らなかったスライドだけを返す", async () => {
    await put(real, 1, "人の市場", gui);
    const whole = { docId: a, markdown: "# 表紙\n\n---\n\n# Aの一枚" };
    const r = await call(ai, "set_deck_markdown", whole);
    expect(r).toMatchObject({ ok: false, code: "slide-changed", changed: [{ index: 1, markdown: expect.stringContaining("人の市場") }] });
    expect(titles()).toEqual(["表紙", "人の市場", "計画", "費用"]);
    expect(await call(ai, "set_deck_markdown", whole)).toMatchObject({ ok: true });
  });

  it("自分だけで続けて直す間は、一度も断られない（挿入・分割・移動・取り消しをはさんでも）", async () => {
    const steps: [string, Json][] = [
      ["set_slide_markdown", { index: 1, markdown: "# Aの市場\n\n- x" }], ["insert_slide", { index: 1, markdown: "# Aの追加", position: "after" }], ["set_slide_markdown", { index: 2, markdown: "# Aの追加 2" }],
      ["move_slide", { fromIndex: 2, toIndex: 0 }], ["set_slide_markdown", { index: 0, markdown: "# Aの先頭" }], ["undo", {}], ["set_slide_markdown", { index: 0, markdown: "# Aの先頭 2" }],
      ["duplicate_slide", { index: 0 }], ["delete_slide", { index: 1 }], ["split_overflowing_slides", {}], ["set_deck_markdown", { markdown: "# Aの全部\n\n---\n\n# 二" }], ["set_slide_markdown", { index: 1, markdown: "# Aの二" }],
    ];
    for (const [tool, args] of steps) expect((await call(ai, tool, { docId: a, ...args })).code, tool).toBeUndefined();
  });

  it("画面からの編集は、今までどおり expectedRev だけで判定する", async () => {
    await put(a, 1, "Aの市場");
    expect(await call(gui, "set_slide_markdown", { docId: real, index: 1, markdown: "# 人の市場", expectedRev: 0 })).toMatchObject({ stale: true });
    expect(await put(real, 1, "人の市場", gui)).toMatchObject({ ok: true });
  });
});

describe("undo / redo は自分の変更にだけ", () => {
  it("#1019 の再現: A の編集の後の、B の undo を断る。A は戻せる。利用者はどれでも戻せる", async () => {
    await put(b, 1, "Bの市場");
    await put(a, 2, "Aの計画");
    expect(await call(ai, "undo", { docId: b })).toMatchObject({ ok: false, code: "undo-not-yours" });
    expect(titles()).toEqual(["表紙", "Bの市場", "Aの計画", "費用"]);
    expect(await call(ai, "undo", { docId: a })).toMatchObject({ ok: true });
    expect(await call(ai, "redo", { docId: b })).toMatchObject({ ok: false, code: "undo-not-yours" });
    expect(await call(ai, "undo", { docId: b })).toMatchObject({ ok: true }); // いちばん上が自分の変更になった
    expect(titles()).toEqual(["表紙", "市場", "計画", "費用"]);
    expect(await call(ai, "undo", { docId: b })).toMatchObject({ ok: false, reason: "nothing-to-undo" });
    await put(a, 0, "Aの表紙");
    expect(await call(gui, "undo", { docId: real })).toMatchObject({ ok: true });
  });

  it("利用者が取り消した変更を、AI は redo で戻せない。利用者の変更も undo できない", async () => {
    await put(a, 1, "Aの市場");
    await call(gui, "undo", { docId: real });
    expect(await call(ai, "redo", { docId: a })).toMatchObject({ ok: false, code: "undo-not-yours" });
    await put(real, 1, "人の市場", gui);
    expect(await call(ai, "undo", { docId: a })).toMatchObject({ ok: false, code: "undo-not-yours" });
    expect(titles()[1]).toBe("人の市場");
  });
});

describe("誰の変更か（#1011）", () => {
  it("続けて変えても、まとまりは会話ごとに分かれ、番号つきの名前が付く。片方をまとめて戻しても、もう片方は残る", async () => {
    await put(a, 1, "Aの市場");
    await put(b, 2, "Bの計画");
    await put(a, 3, "Aの費用");
    const list = await changes();
    expect(list.map((c) => c.by?.replace(/^.* #/, "#"))).toEqual(["#1", "#2", "#1"]);
    expect(list[0].batchId).toBe(list[2].batchId);
    expect(list[1].batchId).not.toBe(list[0].batchId);
    expect(await call(gui, "revert_ai_change", { batchId: list[0].batchId })).toMatchObject({ ok: true });
    expect(titles()).toEqual(["表紙", "市場", "Bの計画", "費用"]);
    expect(JSON.stringify(list)).not.toMatch(/doc_|"app"/); // ハンドルやアプリの鍵は出さない
  });

  it("許可が 1 つだけの資料では番号を付けない", async () => {
    const mine = (await call(ai, "new_project", { templateBase64, markdown: "# Aの資料" })).docId as string;
    await put(mine, 0, "Aの表紙");
    const id = hostDocId(host);
    const { changes: list } = await gui.callTool<{ changes: ChangeView[] }>("list_ai_changes", { docId: id });
    expect(list[0].by).toBeTruthy();
    expect(list[0].by).not.toContain("#");
    const { sharing } = await gui.callTool<{ sharing: SharingView }>("list_client_approvals");
    expect(sharing.documents.find((d) => d.docId === id)!.permissions[0]).toMatchObject({ label: list[0].by, twoUsers: false });
  });
});

describe("1 つのハンドルを 2 つの接続が使う（ADR-0047 D9）", () => {
  it("交互に使われたら印が付く。開き直し（前の接続が戻らない）では付かない", () => {
    let told = 0;
    const access = new DocAccess({ onChange: () => void told++ });
    const who = (conn: string): Caller => ({ user: "local", app: "app", conn, name: "Claude" });
    const h = access.grant("d", who("1"));
    for (const c of ["1", "2", "2", "3"]) access.authorize(h, who(c), "read");
    expect(access.view()[0].twoUsers).toBe(false);
    const before = told;
    access.authorize(h, who("2"), "read");
    expect(access.view()[0].twoUsers).toBe(true);
    expect(told).toBe(before + 1); // 画面に知らせる
    expect(JSON.stringify(access.view())).not.toContain('"conn"');
  });
});

describe("ツールの印（MCP tool annotations・ADR-0047 D9）", () => {
  it("「読むだけ」と印を付けたツールは、どれも資料を変えない。書き換え・削除のツールには「読むだけ」も「足すだけ」も付かない", async () => {
    const names = Object.keys(TOOL_PROFILES).filter((t) => TOOL_PROFILES[t].includes("collab-ai"));
    const hints = new Map(names.map((n) => [n, annotationsOf(n)]));
    const before = host.registry.get(real);
    const [rev, deck, dirty] = [before.rev, JSON.stringify(before.session.deck), before.session.dirty];
    for (const n of names.filter((t) => hints.get(t) && "readOnlyHint" in hints.get(t)! && !/image|html/.test(t))) await call(ai, n, { docId: a, index: 0, type: "flowchart" });
    const after = host.registry.get(real);
    expect([after.rev, JSON.stringify(after.session.deck), after.session.dirty]).toEqual([rev, deck, dirty]);
    for (const n of ["set_slide_markdown", "set_deck_markdown", "delete_slide", "move_slide", "undo", "redo", "save_project", "export_pptx", "close_document"]) expect(hints.get(n), n).toBeUndefined();
    const direct = new Client({ name: "x", version: "1" }); // 一覧に実際に載る形（呼ばないので許可は要らない）
    await direct.connect(new StreamableHTTPClientTransport(new URL(host.url), { requestInit: { headers: { Authorization: `Bearer ${host.token}` } } }));
    const { tools } = await direct.listTools();
    await direct.close();
    expect(Object.fromEntries(tools.map((t) => [t.name, t.annotations]))).toEqual(Object.fromEntries(names.map((n) => [n, hints.get(n)])));
  });
});
