/**
 * doc-permission-http.test.ts — #1008 段階 2（ADR-0047 D2/D3/D5/D8/D9）を、本物の協働ホスト（HTTP）で確かめる。
 *  - AI に見えるのは許可した資料だけ: AI に出すツールを表から総当たりし、本当の docId・ほかの資料・強い秘密が返り値に出ない。
 *  - 渡し方: 共有コード／AI が頼んで利用者が選ぶ／アプリの許可と一緒に。
 *  - 取り消し・アプリの許可の取り消し・資料ごとに共有を終える（編集との競合で、受け付けた変更を失わない）。
 */
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createCollabHost, type CollabHost, type CollabHostOptions } from "../src/mcp/host";
import type { ApprovalView } from "../src/mcp/host-approval";
import type { SharingView } from "../src/mcp/host-sharing";
import { TOOL_PROFILES } from "../src/mcp/tool-profiles";
import { openProject } from "../src/engine/project-io";
import { hostDocId } from "./helpers/shared-docs";

type Json = Record<string, unknown>;
type Call = (name: string, args?: Json) => Promise<Json>;
type View = ApprovalView & { sharing: SharingView };

let templateBase64: string;
beforeAll(() => void (templateBase64 = readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")).toString("base64")));

let host: CollabHost;
const closers: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c().catch(() => {});
  await host.close();
});
const start = async (o: CollabHostOptions = {}): Promise<Call> => {
  host = await createCollabHost({ port: 0, hostJsonPath: null, approvalWaitMs: 5000, seedWaitMs: 50, requestWaitMs: 5000, ...o });
  return connect("gui", host.guiToken);
};
async function connect(name: string, token = host.token): Promise<Call> {
  const c = new Client({ name, version: "1" });
  await c.connect(new StreamableHTTPClientTransport(new URL(host.url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  closers.push(() => c.close());
  return async (tool, args = {}) => {
    const r = (await c.callTool({ name: tool, arguments: args })) as { content: { text?: string }[]; isError?: boolean };
    const text = r.content[0]?.text ?? "";
    try {
      const v = JSON.parse(text) as Json | string;
      return typeof v === "string" ? { text: v } : v;
    } catch {
      return { text, isError: r.isError };
    }
  };
}
const until = async <T>(f: () => Promise<T | undefined>): Promise<T> => {
  for (let i = 0; i < 150; i++) {
    const v = await f();
    if (v !== undefined) return v;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("timeout");
};
const view = async (gui: Call): Promise<View> => (await gui("list_client_approvals")) as unknown as View;
/** 許可済みの AI アプリの接続。`docId` を渡すと、アプリの許可と一緒にその資料も使えるようにする。 */
async function allowedApp(gui: Call, name: string, docId?: string): Promise<Call> {
  const ai = await connect(name);
  const first = ai("list_templates");
  const p = await until(async () => (await view(gui)).pending.find((x) => x.name === name));
  await gui("decide_client_approval", { requestId: p.requestId, decision: "allow", ...(docId ? { docId } : {}) });
  await first;
  return ai;
}
const newDeck = async (call: Call, title: string): Promise<string> => (await call("new_project", { templateBase64, markdown: `# ${title}\n\n---\n\n# 2 枚目\n\n- a` })).docId as string;
const asked = (gui: Call) => until(async () => (await view(gui)).sharing.requests[0]);

describe("AI に見えるのは、許可した資料だけ", () => {
  it("AI に出すすべてのツールの返り値に、本当の docId・ほかの資料・強い秘密が出ない（ツールの表から総当たり）", async () => {
    const gui = await start();
    const secretTitle = "社外秘の買収計画";
    await newDeck(gui, secretTitle);
    const other = hostDocId(host);
    const ai = await allowedApp(gui, "Claude");
    const docId = await newDeck(ai, "案件 A");
    const mine = hostDocId(host);
    const memo = (await gui("add_request_memo", { docId: mine, index: 0, text: "写真を" })) as { memo: { memoId: string } };
    const otherMemo = (await gui("add_request_memo", { docId: other, index: 0, text: "ひみつのメモ" })) as { memo: { memoId: string } };
    await gui("report_focus", { docId: other, indices: [0] });

    const idx = { index: 0, docId };
    const args: Record<string, Json> = {
      open_project: { dataBase64: (await gui("save_project", { docId: mine })).dataBase64 as string },
      new_project: { templateBase64, markdown: "# 別" }, use_template: { id: "nope" }, create_template: {}, get_diagram_guide: { type: "flowchart" },
      get_slide_markdown: idx, get_slide: idx, get_slide_fix_request: idx, get_slide_html: idx, get_slide_image: idx, get_image_grid: { ...idx, figure: 1 }, snap_mark: { ...idx, x: 10, y: 10 },
      set_review_rules: { docId, rules: {} }, set_slide_markdown: { ...idx, markdown: "# 案件 A 改" }, set_deck_markdown: { docId, markdown: "# 案件 A\n\n---\n\n# 二\n\n- a: 1\n- b: 2" },
      convert_bullets_to_table: { index: 1, docId }, set_slide_diagram: { index: 1, docId, source: "flowchart TB\n a-->b", format: "mermaid" }, apply_design_intent: { index: 1, docId, intent: '[{"op":"relayout","direction":"LR"}]' },
      insert_slide: { ...idx, markdown: "# 追加" }, delete_slide: { index: 1, docId }, move_slide: { fromIndex: 0, toIndex: 1, docId }, duplicate_slide: idx,
      adjust_template: { docId, recipe: '{"scale":{"body":0.9}}' }, resolve_request_memo: { memoId: memo.memo.memoId }, request_document: { shareCode: "share_wrong" },
    };
    const tools = Object.keys(TOOL_PROFILES).filter((t) => TOOL_PROFILES[t].includes("collab-ai"));
    // 許可を返すのは最後に。画像・PDF はブラウザの有無で結果が変わるが、どちらでも漏れないことだけを見る。
    const order = [...tools.filter((t) => t !== "close_document"), "close_document"];
    const forbidden = [mine, other, secretTitle, "ひみつのメモ", host.token, host.guiToken];
    for (const tool of order) {
      for (const a of [args[tool] ?? { docId }, ...(args[tool] && "docId" in args[tool] ? [{ ...args[tool], docId: other }] : [{ docId: other }]), {}]) {
        const text = JSON.stringify(await ai(tool, a));
        for (const s of forbidden) expect(text.includes(s), `${tool}(${Object.keys(a).join()}) が ${s} を返した`).toBe(false);
      }
    }
    expect(await gui("get_slide_markdown", { docId: other, index: 0 })).toMatchObject({ text: expect.stringContaining(secretTitle) }); // 触られてもいない
    expect((await ai("resolve_request_memo", { memoId: otherMemo.memo.memoId })).reason).toBe("memo-not-found");
  }, 120_000);

  it("別のアプリがハンドルを知っても使えない。読むことも書くこともできず、資料は変わらない", async () => {
    const gui = await start();
    const claude = await allowedApp(gui, "Claude");
    const codex = await allowedApp(gui, "Codex");
    const docId = await newDeck(claude, "案件 A");
    for (const [tool, a] of [["get_deck", {}], ["set_slide_markdown", { index: 0, markdown: "# x" }], ["undo", {}], ["close_document", {}], ["augment_template", {}]] as const) {
      expect(await codex(tool, { docId, ...a }), tool).toMatchObject({ ok: false, code: "document-not-shared" });
    }
    expect(host.registry.list()[0].rev).toBe(0);
  });

  it("GUI への一覧に、ハンドルも共有コードも出ない", async () => {
    const gui = await start();
    const ai = await allowedApp(gui, "Claude");
    const docId = await newDeck(ai, "案件 A");
    const { code } = (await gui("create_share_code", { docId: hostDocId(host) })) as { code: string };
    const v = await view(gui);
    expect(v.sharing.documents).toMatchObject([{ docId: hostDocId(host), reserved: 1, permissions: [{ name: "Claude" }] }]);
    expect(JSON.stringify(v)).not.toContain(docId);
    expect(JSON.stringify(v)).not.toContain(code);
  });

  it("計測の記録にも、ハンドルと共有コードは出ない", async () => {
    const dir = mkdtempSync(join(tmpdir(), "slidecraft-perm-"));
    closers.push(async () => rmSync(dir, { recursive: true, force: true }));
    const metricsPath = join(dir, "m.jsonl");
    const gui = await start({ metricsPath });
    const ai = await allowedApp(gui, "Claude");
    const docId = await newDeck(ai, "案件 A");
    const { code } = (await gui("create_share_code", { docId: hostDocId(host) })) as { code: string };
    const again = (await ai("request_document", { shareCode: code })).docId as string;
    await ai("get_deck", { docId: again });
    const log = await until(async () => { const t = readFileSync(metricsPath, "utf8"); return t.includes('"get_deck"') ? t : undefined; });
    for (const s of [docId, again, code]) expect(log).not.toContain(s);
  });
});

describe("資料の渡し方", () => {
  it("共有コード: ダイアログ無しで、題名と書き方の約束つきで渡る。2 回目は断る。人の画面にはすぐ編集が届く", async () => {
    const gui = await start();
    const ai = await allowedApp(gui, "Claude");
    const real = await newDeck(gui, "役員会の資料");
    const { code } = (await gui("create_share_code", { docId: real })) as { code: string };
    const got = await ai("request_document", { shareCode: code });
    expect(got).toMatchObject({ title: "役員会の資料", slideCount: 2, contract: expect.anything() });
    expect((await view(gui)).sharing.requests).toEqual([]);
    expect(await ai("set_slide_markdown", { docId: got.docId, index: 0, markdown: "# 役員会の資料（改）" })).toMatchObject({ rev: 1, docId: got.docId });
    expect((await gui("get_slide_markdown", { docId: real, index: 0 })).text).toContain("（改）");
    expect(await ai("request_document", { shareCode: code })).toMatchObject({ ok: false, code: "share-code-invalid" });
  });

  it("許可していないアプリには、共有コードだけでは渡らない（アプリの許可が先に要る）", async () => {
    const gui = await start({ approvalWaitMs: 30 });
    const real = await newDeck(gui, "役員会の資料");
    const { code } = (await gui("create_share_code", { docId: real })) as { code: string };
    const stranger = await connect("unknown");
    expect(await stranger("request_document", { shareCode: code })).toMatchObject({ ok: false, code: "authorization-pending" });
    expect((await view(gui)).sharing.documents[0].permissions).toEqual([]);
  });

  it("AI が頼む: 利用者が選んだ資料が渡る。画面にはアプリの名前と理由が出る", async () => {
    const gui = await start();
    const ai = await allowedApp(gui, "Claude");
    const [a] = [await newDeck(gui, "案件 A"), await newDeck(gui, "案件 B")];
    const p = ai("request_document", { reason: "表紙の文を直す" });
    const q = await asked(gui);
    expect(q).toMatchObject({ name: "Claude", reason: "表紙の文を直す" });
    expect(await gui("decide_document_request", { requestId: q.requestId, docId: a })).toEqual({ ok: true });
    expect(await p).toMatchObject({ title: "案件 A" });
  });

  it("待ちきれなかった依頼は、同じ requestId で続けられる", async () => {
    const gui = await start({ requestWaitMs: 30 });
    const ai = await allowedApp(gui, "Claude");
    const a = await newDeck(gui, "案件 A");
    expect(await ai("request_document")).toMatchObject({ ok: false, code: "document-request-pending" });
    const { requestId } = await asked(gui);
    await gui("decide_document_request", { requestId, docId: a });
    expect(await ai("request_document", { requestId })).toMatchObject({ title: "案件 A" });
  });

  it("断ると渡らず、1 分間はもう一度頼んでもダイアログが出ない", async () => {
    const gui = await start();
    const ai = await allowedApp(gui, "Claude");
    const p = ai("request_document");
    await gui("decide_document_request", { requestId: (await asked(gui)).requestId, docId: null });
    expect(await p).toMatchObject({ ok: false, code: "document-access-denied" });
    expect(await ai("request_document")).toMatchObject({ ok: false, code: "document-access-denied" });
    expect((await view(gui)).sharing.requests).toEqual([]);
  });

  it("初めてのアプリ: アプリの許可と一緒に渡した資料は、次の依頼で、ダイアログ無しで渡る", async () => {
    const gui = await start();
    const a = await newDeck(gui, "案件 A");
    const ai = await allowedApp(gui, "Claude", a);
    expect(await ai("request_document")).toMatchObject({ title: "案件 A" });
    expect((await view(gui)).sharing.requests).toEqual([]);
  });
});

describe("取り消しと、共有を終える", () => {
  it("1 件の取り消しはその資料だけ。アプリの許可の取り消しは、そのアプリの分すべて", async () => {
    const gui = await start();
    const ai = await allowedApp(gui, "Claude");
    const [a, b] = [await newDeck(ai, "案件 A"), await newDeck(ai, "案件 B")];
    const v = await view(gui);
    const permA = v.sharing.documents[0].permissions[0].id;
    expect(await gui("revoke_document_permission", { permissionId: permA })).toEqual({ ok: true });
    expect(await ai("get_deck", { docId: a })).toMatchObject({ code: "document-not-shared" });
    expect(await ai("get_deck", { docId: b })).toHaveProperty("slides");
    await gui("revoke_client_approval", { key: v.grants[0].key });
    expect((await view(gui)).sharing.documents.map((d) => d.permissions)).toEqual([[], []]);
    expect(host.registry.size).toBe(2); // 資料は利用者に残る
  });

  it("共有を終えると、最後の内容が返り、AI は触れなくなる。ほかの資料は続く", async () => {
    const gui = await start();
    const ai = await allowedApp(gui, "Claude");
    const a = await newDeck(ai, "案件 A");
    const realA = hostDocId(host);
    const b = await newDeck(ai, "案件 B");
    await ai("set_slide_markdown", { docId: a, index: 0, markdown: "# 最後の内容" });
    const r = (await gui("end_document_sharing", { docId: realA })) as { dataBase64: string };
    const { deck } = await openProject(new Uint8Array(Buffer.from(r.dataBase64, "base64")));
    expect(JSON.stringify(deck)).toContain("最後の内容");
    expect(await ai("set_slide_markdown", { docId: a, index: 0, markdown: "# x" })).toMatchObject({ code: "document-not-shared" });
    expect(await ai("get_deck", { docId: b })).toHaveProperty("slides");
  });

  it("編集と「終える」が重なっても、受け付けた変更は最後の内容に必ず入っている", async () => {
    const gui = await start();
    const ai = await allowedApp(gui, "Claude");
    const docId = await newDeck(ai, "案件 A");
    const real = hostDocId(host);
    const edits = Array.from({ length: 8 }, (_, i) => ai("insert_slide", { docId, index: 0, position: "after", markdown: `# 追加 ${i}` }).then((r) => ({ i, ok: typeof r.rev === "number", r })));
    await new Promise((r) => setTimeout(r, 5));
    const end = gui("end_document_sharing", { docId: real });
    const done = await Promise.all(edits);
    const deck = JSON.stringify((await openProject(new Uint8Array(Buffer.from((await end).dataBase64 as string, "base64")))).deck);
    for (const e of done) {
      if (e.ok) expect(deck).toContain(`追加 ${e.i}`);
      else expect(e.r).toMatchObject({ code: "document-not-shared" });
    }
  });
});
