/**
 * collab-request-memos-862.test.ts — #862（ADR-0042 D3「依頼メモ」）: 本物の協働ホスト（HTTP・GUI 用と AI 用の 2 つの
 * bearer）で、GUI が付けたメモを AI が一覧で読み、構造の変更の後も同じスライドを指し、AI は完了にできるが
 * 本文は変えられず、共有していない文書のメモは AI に見えないことを確かめる。host.ts の配線（onMutated での
 * 写し直し・閉じた文書のメモの破棄）もここで通す。
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { createCollabHost, type CollabHost } from "../src/mcp/host";
import { CollabClient } from "../src/ipc/collab-client";
import { hostDocId } from "./helpers/shared-docs";
import { createSession } from "../src/mcp/session";
import { parseMd } from "../src/engine/md-parser";

type Memo = { memoId: string; docId: string; docTitle: string; slideIndex: number | null; slideTitle: string; text: string; status: string; resolution?: string };
type ListRes = { ok: boolean; memos: Memo[]; openCount: number; hint: string };

let templateB64: string;
beforeAll(() => {
  templateB64 = readFileSync(resolve(__dirname, "fixtures/templates/技術報告_スタンダード水色_全レイアウト見本.pptx")).toString("base64");
});

let host: CollabHost;
const clients: CollabClient[] = [];
beforeEach(async () => {
  host = await createCollabHost({ port: 0, hostJsonPath: null, requireClientApproval: false });
});
afterEach(async () => {
  for (const c of clients.splice(0)) {
    try {
      await c.close();
    } catch {
      /* ignore */
    }
  }
  await host.close();
});

async function client(token: string): Promise<CollabClient> {
  const c = new CollabClient({ url: host.url, token, as: token === host.guiToken ? "gui" : "direct-ai" });
  await c.connect();
  clients.push(c);
  return c;
}

/** AI が作った（＝共有済みの）4 枚の文書と、GUI・AI の 2 接続。 */
async function setup() {
  const ai = await client(host.token);
  const gui = await client(host.guiToken);
  const md = "# 表紙\n\n---\n\n# 現状\n\n- a\n\n---\n\n# 課題\n\n- b\n\n---\n\n# まとめ\n\n- c";
  const { docId } = await ai.callTool<{ docId: string }>("new_project", { templateBase64: templateB64, markdown: md });
  return { ai, gui, docId, hostDoc: hostDocId(host) }; // hostDoc＝GUI の呼び名（AI の docId は許可のハンドル・ADR-0047）
}

describe("#862 協働ホスト: 依頼メモ", () => {
  it("受け入れ: GUI が付けたメモを AI が読み、insert/move/delete/duplicate の後も同じスライドを指す", async () => {
    const { ai, gui, docId, hostDoc } = await setup();
    const add = await gui.callTool<{ ok: boolean; memo: Memo }>("add_request_memo", { docId: hostDoc, index: 2, text: "ここを図にしたい" });
    expect(add.memo).toMatchObject({ slideIndex: 2, slideTitle: "課題", status: "open" });

    const seen = async () => (await ai.callTool<ListRes>("list_request_memos", { docId })).memos[0];
    expect(await seen()).toMatchObject({ docId, slideIndex: 2, slideTitle: "課題", text: "ここを図にしたい" });

    await ai.callTool("insert_slide", { docId, index: 0, markdown: "# 新しい章", position: "after" }); // 課題 → 3
    expect((await seen()).slideIndex).toBe(3);
    await gui.callTool("move_slide", { docId: hostDoc, fromIndex: 3, toIndex: 0 }); // GUI の編集でも写す（課題 → 0）
    expect((await seen()).slideIndex).toBe(0);
    await ai.callTool("get_deck_markdown", { docId }); // 利用者が動かした後なので、読み直してから直す（#1019）
    await ai.callTool("duplicate_slide", { docId, index: 0, position: "before" }); // 複製が 0、元の課題は 1
    expect((await seen()).slideIndex).toBe(1);
    await ai.callTool("delete_slide", { docId, index: 0 }); // 複製を消す → 課題は 0
    expect((await seen()).slideIndex).toBe(0);
    await ai.callTool("undo", { docId }); // undo で戻った deck でも同じスライドを指す（課題は 1）
    expect((await seen()).slideIndex).toBe(1);
    await ai.callTool("delete_slide", { docId, index: 1 }); // 課題そのものを消す → 位置不明
    expect(await seen()).toMatchObject({ slideIndex: null, slideTitle: "課題" });
  });

  it("別のスライドの中身を書き換えても（AI・GUI とも）、メモは同じスライドを指したまま", async () => {
    const { ai, gui, docId, hostDoc } = await setup();
    await gui.callTool("add_request_memo", { docId: hostDoc, index: 2, text: "ここを図にしたい" });
    await ai.callTool("set_slide_markdown", { docId, index: 1, markdown: "# 現状（改）\n\n- a2" });
    await gui.callTool("set_slide_markdown", { docId: hostDoc, index: 3, markdown: "# まとめ（改）\n\n- c2" });
    await ai.callTool("insert_slide", { docId, index: 0, markdown: "# 新しい章", position: "after" });
    const m = (await ai.callTool<ListRes>("list_request_memos", { docId })).memos[0];
    expect(m).toMatchObject({ slideIndex: 3, slideTitle: "課題" });
  });

  it("AI は完了にできる（本文は変わらない）。既定の一覧は open だけ、includeResolved で完了も出る", async () => {
    const { ai, gui, docId, hostDoc } = await setup();
    const { memo } = await gui.callTool<{ memo: Memo }>("add_request_memo", { docId: hostDoc, index: 1, text: "数字を最新に" });
    const r = await ai.callTool<{ ok: boolean; memo: Memo }>("resolve_request_memo", { memoId: memo.memoId, resolution: "2026 年の数字に更新" });
    expect(r.memo).toMatchObject({ status: "resolved", text: "数字を最新に", resolution: "2026 年の数字に更新" });
    const open = await ai.callTool<ListRes>("list_request_memos", { docId });
    expect(open).toMatchObject({ memos: [], openCount: 0 });
    const all = await ai.callTool<ListRes>("list_request_memos", { docId, includeResolved: true });
    expect(all.memos.map((m) => m.status)).toEqual(["resolved"]);
  });

  it("AI には付ける・消す口が無い（GUI 専用・登録表は tests/mcp-tool-profiles.test.ts が ratchet）", async () => {
    const { ai, docId } = await setup();
    await expect(ai.callTool("add_request_memo", { docId, index: 0, text: "x" })).rejects.toThrow();
    await expect(ai.callTool("remove_request_memo", { memoId: "x" })).rejects.toThrow();
  });

  it("許可していない資料のメモは AI の一覧に出ず、完了にもできない（memo-not-found・題名を漏らさない）", async () => {
    const { ai, gui, docId } = await setup();
    const s = createSession(null);
    s.deck = parseMd("# 社外秘の下書き\n\n---\n\n# 2 枚目");
    const priv = host.registry.create(s, "社外秘の下書き", true);
    const { memo } = await gui.callTool<{ memo: Memo }>("add_request_memo", { docId: priv.docId, index: 0, text: "見せないで" });
    const list = await ai.callTool<ListRes>("list_request_memos", { docId });
    expect(list.memos).toEqual([]);
    const r = await ai.callTool<Record<string, unknown>>("resolve_request_memo", { memoId: memo.memoId });
    expect(r).toEqual({ ok: false, reason: "memo-not-found" });
    expect(JSON.stringify(list) + JSON.stringify(r)).not.toContain("社外秘");
    // docId を省いた AI には、件数も教えずに断る
    expect(await ai.callTool("list_request_memos", {})).toMatchObject({ ok: false, code: "document-not-selected" });
    const guiList = await gui.callTool<ListRes>("list_request_memos", {});
    expect(guiList.memos.map((m) => m.text)).toEqual(["見せないで"]);
  });

  it("文書を閉じるとその文書のメモは消える", async () => {
    const { ai, gui, docId, hostDoc } = await setup();
    await gui.callTool("add_request_memo", { docId: hostDoc, index: 0, text: "表紙の写真" });
    await gui.callTool("close_document", { docId: hostDoc, force: true });
    const list = await gui.callTool<ListRes>("list_request_memos", {});
    expect(list.memos).toEqual([]);
    expect(list.hint).toBe("依頼メモはありません。");
    expect(await ai.callTool("list_request_memos", { docId })).toMatchObject({ ok: false, code: "document-not-shared" });
  });
});
