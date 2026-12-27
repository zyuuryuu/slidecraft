/**
 * mcp-user-focus-847.test.ts — #847（ADR-0042 段 1）: GUI の選択を AI アプリに渡す（report_focus → get_user_focus）と、
 * 定型の依頼を MCP プロンプトとして出す。
 *
 * 協働ホストの 2 接続（GUI と、許可した資料だけが見える AI — ADR-0047 D2）を、registry と FocusStore を共有する
 * 2 つの buildServer で再現する（host.ts が接続ごとに HostContext を作るのと同じ形）。
 */
import { describe, it, expect } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/client";
import { parseMd } from "../src/engine/md-parser";
import { createSession } from "../src/mcp/session";
import { buildServer } from "../src/mcp/server";
import { DocRegistry, MemTemplateStore, type HostContext } from "../src/mcp/host-core";
import { aiSide } from "./helpers/shared-docs";
import { FocusStore } from "../src/mcp/host-focus";

type CallRes = { content: Array<{ text?: string }>; isError?: boolean };

function hostCtx(registry: DocRegistry, focus: FocusStore, sharedOnly: boolean): HostContext {
  return { registry, active: () => undefined, setActive: () => {}, sharedOnly, templates: new MemTemplateStore(), focus };
}

async function connect(host?: HostContext): Promise<Client> {
  const server = buildServer(createSession(null), host ? { host, registerResources: false } : {});
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await server.connect(serverT);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientT);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const r = (await client.callTool({ name, arguments: args })) as unknown as CallRes;
  return JSON.parse(r.content[0]?.text ?? "{}") as Record<string, unknown>;
}

/** 3 枚の deck を持つ Session（focus は枚数だけを見るので、テンプレは要らない）。 */
function deckSession() {
  const s = createSession(null);
  s.deck = parseMd("# 表紙\n\n---\n\n# 現状\n\n- a\n\n---\n\n# 課題\n\n- b");
  return s;
}

async function setup() {
  const registry = new DocRegistry();
  const focus = new FocusStore();
  const shared = registry.create(deckSession(), "移行計画", true);
  const priv = registry.create(deckSession(), "下書き（非公開）", false);
  const gui = await connect(hostCtx(registry, focus, false));
  const view = aiSide(registry);
  const ai = await connect(hostCtx(view.registry, focus, true));
  /** AI が持つ、shared の許可のハンドル（priv の許可は無い） */
  const docId = view.registry.given(shared.docId).docId;
  return { registry, shared, priv, gui, ai, docId };
}

describe("#847 GUI の選択を AI に渡す（get_user_focus）", () => {
  it("GUI が report_focus した文書とスライドを、AI の get_user_focus が自分の docId と indices で返す", async () => {
    const { shared, gui, ai, docId } = await setup();
    const r = await call(gui, "report_focus", { docId: shared.docId, indices: [2, 1] });
    expect(r.ok).toBe(true);
    const f = await call(ai, "get_user_focus", { docId });
    expect(f.ok).toBe(true);
    expect(f.focus).toMatchObject({ docId, title: "移行計画", indices: [1, 2], primaryIndex: 2, slideCount: 3 });
    expect(typeof (f.focus as { updatedAt: unknown }).updatedAt).toBe("string");
  });

  it("許可していない資料を見ているときは、AI に題名も番号も返さない（docId を省いても、自分の資料を渡しても）", async () => {
    const { priv, gui, ai, docId } = await setup();
    await call(gui, "report_focus", { docId: priv.docId, indices: [0] });
    for (const [args, reason] of [[{}, "docid-needed"], [{ docId }, "other-document"]] as const) {
      const f = await call(ai, "get_user_focus", args);
      expect(f.ok).toBe(true);
      expect(f.focus).toBeNull();
      expect(f.reason).toBe(reason);
      expect(JSON.stringify(f)).not.toContain("下書き");
      expect(JSON.stringify(f)).not.toContain(priv.docId);
    }
    expect(await call(ai, "get_user_focus", { docId: priv.docId })).toMatchObject({ ok: false, code: "document-not-shared" });
  });

  it("GUI がまだ何も報告していなければ focus:null と理由（never-silent）", async () => {
    const { ai, docId } = await setup();
    const f = await call(ai, "get_user_focus", { docId });
    expect(f).toMatchObject({ ok: true, focus: null, reason: "no-report" });
    expect(typeof f.hint).toBe("string");
  });

  it("GUI がローカルのタブに移った（docId:null）・報告した文書が閉じられた → focus:null と理由", async () => {
    const { registry, shared, gui, ai, docId } = await setup();
    await call(gui, "report_focus", { docId: null, indices: [] });
    expect(await call(gui, "get_user_focus")).toMatchObject({ focus: null, reason: "not-a-host-doc" });
    expect(await call(ai, "get_user_focus", { docId })).toMatchObject({ focus: null, reason: "other-document" }); // 何を見ているかは言わない
    await call(gui, "report_focus", { docId: shared.docId, indices: [0] });
    registry.remove(shared.docId);
    expect(await call(gui, "get_user_focus")).toMatchObject({ focus: null, reason: "doc-closed" });
    expect(await call(ai, "get_user_focus", { docId })).toMatchObject({ ok: false, code: "document-not-shared" });
  });

  it("文書の枚数を超える・負の index は落とす（嘘の番号を AI に渡さない）", async () => {
    const { shared, gui, ai, docId } = await setup();
    await call(gui, "report_focus", { docId: shared.docId, indices: [0, 7, -1, 0] });
    const f = await call(ai, "get_user_focus", { docId });
    expect(f.focus).toMatchObject({ indices: [0], primaryIndex: 0 });
  });

  it("report_focus は GUI 専用・get_user_focus は協働のみ（solo には GUI が無い）", async () => {
    const { gui, ai } = await setup();
    const solo = await connect();
    const names = async (c: Client) => (await c.listTools()).tools.map((t) => t.name);
    expect(await names(gui)).toEqual(expect.arrayContaining(["report_focus", "get_user_focus"]));
    expect(await names(ai)).toContain("get_user_focus");
    expect(await names(ai)).not.toContain("report_focus");
    expect(await names(solo)).not.toContain("get_user_focus");
    expect(await names(solo)).not.toContain("report_focus");
  });
});

describe("#847 定型の依頼（MCP プロンプト）", () => {
  const NAMES = ["fix_selected_slides", "make_deck", "review_deck"];

  it("prompts/list に 3 本（solo でも協働 AI でも同じ）", async () => {
    const { ai } = await setup();
    const solo = await connect();
    for (const c of [solo, ai]) {
      const list = await c.listPrompts();
      expect(list.prompts.map((p) => p.name).sort()).toEqual(NAMES);
      for (const p of list.prompts) expect(p.description?.length ?? 0).toBeGreaterThan(0);
    }
  });

  it("make_deck は依頼文を埋め、章立てを先に示して了承を待つ手順を含む", async () => {
    const solo = await connect();
    const r = await solo.getPrompt({ name: "make_deck", arguments: { request: "CRM 移行の進捗報告" } });
    const text = r.messages.map((m) => (m.content.type === "text" ? m.content.text : "")).join("\n");
    expect(r.messages[0]?.role).toBe("user");
    expect(text).toContain("CRM 移行の進捗報告");
    expect(text).toMatch(/章立て/);
    expect(text).toMatch(/了承/);
    expect(text).toContain("set_deck_markdown");
    expect(text).toContain("get_deck_issues");
  });

  it("fix_selected_slides は get_user_focus から始め、使えないときはスライドを聞く", async () => {
    const solo = await connect();
    const r = await solo.getPrompt({ name: "fix_selected_slides", arguments: { instruction: "もっと短く" } });
    const text = r.messages.map((m) => (m.content.type === "text" ? m.content.text : "")).join("\n");
    expect(text).toContain("get_user_focus");
    expect(text).toContain("もっと短く");
    expect(text).toMatch(/聞/);
  });

  it("#862: fix_selected_slides と review_deck は依頼メモを読み（list_request_memos）、片付けたら完了にする（resolve_request_memo）", async () => {
    const solo = await connect();
    for (const name of ["fix_selected_slides", "review_deck"]) {
      const r = await solo.getPrompt({ name, arguments: {} });
      const text = r.messages.map((m) => (m.content.type === "text" ? m.content.text : "")).join("\n");
      expect(text, name).toContain("list_request_memos");
      expect(text, name).toContain("resolve_request_memo");
    }
  });

  it("引数を省いても本文が返る（依頼文・指示は任意）", async () => {
    const solo = await connect();
    for (const name of NAMES) {
      const r = await solo.getPrompt({ name, arguments: {} });
      expect(r.messages.length).toBeGreaterThan(0);
    }
  });

  it("プロンプト本文が名指しするツールは実在する（存在しない名前を AI に教えない）", async () => {
    const { ai } = await setup();
    const tools = new Set((await ai.listTools()).tools.map((t) => t.name)); // 読むのは AI
    const solo = await connect();
    for (const name of NAMES) {
      const r = await solo.getPrompt({ name, arguments: {} });
      const text = r.messages.map((m) => (m.content.type === "text" ? m.content.text : "")).join("\n");
      for (const m of text.matchAll(/\b([a-z]+(?:_[a-z]+)+)\b/g)) expect(tools, `${name} が名指しする ${m[1]}`).toContain(m[1]);
    }
  });
});
