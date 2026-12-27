/**
 * collab-ai-changes-d4.test.ts — ADR-0042 D4: 本物の協働ホスト（HTTP・GUI と AI の 2 接続）で、AI の変更が一覧に並び、
 * GUI が 1 件・1 まとまりずつ戻せること。戻すのは通常の確定なので rev が進み、undo で戻したこと自体を取り消せる。
 * host.ts の配線（onMutated での記録・人の変更でまとまりが切れる・閉じた文書の記録の破棄）もここで通す。
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { createCollabHost, type CollabHost } from "../src/mcp/host";
import { CollabClient } from "../src/ipc/collab-client";
import { hostDocId } from "./helpers/shared-docs";

type Change = { changeId: string; batchId: string; tool: string; kind: string; slides: Array<{ index: number | null; title: string }>; status: string; canRevert: boolean };
type ListRes = { ok: boolean; changes: Change[] };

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

async function setup() {
  const ai = await client(host.token);
  const gui = await client(host.guiToken);
  const md = "# 表紙\n\n---\n\n# 現状\n\n- a\n\n---\n\n# 課題\n\n- b\n\n---\n\n# まとめ\n\n- c";
  const { docId } = await ai.callTool<{ docId: string }>("new_project", { templateBase64: templateB64, markdown: md });
  const hostDoc = hostDocId(host); // GUI の呼び名（AI の docId は許可のハンドル・ADR-0047）
  const list = async () => (await gui.callTool<ListRes>("list_ai_changes", { docId: hostDoc })).changes;
  return { ai, gui, docId, hostDoc, list };
}

describe("ADR-0042 D4 協働ホスト: AI の変更の一覧と取り消し", () => {
  it("受け入れ: AI の 2 件の変更が 1 まとまりで並び、1 件だけ戻すとそのスライドだけ戻り、後の変更は残る", async () => {
    const { ai, gui, docId, hostDoc, list } = await setup();
    await ai.callTool("set_slide_markdown", { docId, index: 1, markdown: "# 現状（AI）\n\n- a2" });
    await ai.callTool("insert_slide", { docId, index: 2, markdown: "# 追加（AI）", position: "after" });
    const changes = await list();
    expect(changes.map((c) => [c.tool, c.kind, c.status, c.canRevert])).toEqual([
      ["set_slide_markdown", "edit", "applied", true],
      ["insert_slide", "insert", "applied", true],
    ]);
    expect(changes[0].batchId).toBe(changes[1].batchId);
    expect(changes[1].slides).toEqual([{ index: 3, title: "追加（AI）" }]);

    const detail = await gui.callTool<{ slides: Array<{ beforeMd: string; afterMd: string }> }>("get_ai_change", { changeId: changes[0].changeId });
    expect(detail.slides[0].beforeMd).toContain("現状");
    expect(detail.slides[0].afterMd).toContain("現状（AI）");

    const r = await gui.callTool<{ ok: boolean; rev: number; reverted: string[] }>("revert_ai_change", { changeId: changes[0].changeId });
    expect(r).toMatchObject({ ok: true, reverted: [changes[0].changeId] });
    const md = (await ai.callTool<string>("get_deck_markdown", { docId }));
    expect(md).toContain("# 現状\n");
    expect(md).not.toContain("現状（AI）");
    expect(md).toContain("追加（AI）");
    expect((await list()).map((c) => c.status)).toEqual(["reverted", "applied"]);

    await gui.callTool("undo", { docId: hostDoc }); // 戻したこと自体を undo できる
    expect((await list()).map((c) => c.status)).toEqual(["applied", "applied"]);
  });

  it("まとまりごと戻すと、その作業の変更を新しい順に全部戻す", async () => {
    const { ai, gui, docId, list } = await setup();
    const before = (await ai.callTool<string>("get_deck_markdown", { docId }));
    await ai.callTool("set_slide_markdown", { docId, index: 1, markdown: "# 現状（AI）" });
    await ai.callTool("move_slide", { docId, fromIndex: 3, toIndex: 0 });
    await ai.callTool("delete_slide", { docId, index: 3 });
    const [first] = await list();
    const r = await gui.callTool<{ ok: boolean; reverted: string[] }>("revert_ai_change", { batchId: first.batchId });
    expect(r.ok).toBe(true);
    expect(r.reverted).toHaveLength(3);
    expect((await ai.callTool<string>("get_deck_markdown", { docId }))).toBe(before);
  });

  it("人が後からそのスライドを直していたら戻さない（changed-later）。人の変更でまとまりが切れる", async () => {
    const { ai, gui, docId, hostDoc, list } = await setup();
    await ai.callTool("set_slide_markdown", { docId, index: 1, markdown: "# 現状（AI）" });
    await gui.callTool("set_slide_markdown", { docId: hostDoc, index: 1, markdown: "# 現状（人）" });
    await ai.callTool("set_slide_markdown", { docId, index: 2, markdown: "# 課題（AI）" });
    const changes = await list();
    expect(changes.map((c) => c.status)).toEqual(["changed-later", "applied"]);
    expect(changes[0].canRevert).toBe(false);
    expect(changes[0].batchId).not.toBe(changes[1].batchId);
    const r = await gui.callTool<Record<string, unknown>>("revert_ai_change", { changeId: changes[0].changeId });
    expect(r).toEqual({ ok: false, reason: "changed-later" });
  });

  it("AI には一覧・取り消しの口が無い（GUI 専用）。文書を閉じると記録も消える", async () => {
    const { ai, gui, docId, hostDoc } = await setup();
    await ai.callTool("set_slide_markdown", { docId, index: 1, markdown: "# 現状（AI）" });
    await expect(ai.callTool("list_ai_changes", { docId })).rejects.toThrow();
    await expect(ai.callTool("revert_ai_change", { changeId: "x" })).rejects.toThrow();
    const { changes } = await gui.callTool<ListRes>("list_ai_changes", { docId: hostDoc });
    await gui.callTool("close_document", { docId: hostDoc, force: true });
    const r = await gui.callTool<Record<string, unknown>>("revert_ai_change", { changeId: changes[0].changeId });
    expect(r).toEqual({ ok: false, reason: "change-not-found" });
  });
});
