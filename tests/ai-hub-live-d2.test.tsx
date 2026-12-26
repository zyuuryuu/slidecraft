// @vitest-environment jsdom
/**
 * ai-hub-live-d2.test.tsx — ADR-0042 D2-D4 を、本物の協働ホストにつないだ ✨ AI パネル（AiHub）の操作で確かめる。
 * GUI 用の接続（guiToken）を AiHub の callHost にし、AI 用の接続で AI アプリの代わりに編集する。
 *  - AI がまだ何も変えていない → 「頼み方」の顔。依頼メモを付けると AI の一覧に出る。
 *  - AI が変えた → 「変更の一覧」の顔。「戻す」でホストの deck のそのスライドだけが戻る。
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "fs";
import { resolve } from "path";
import i18n from "../src/i18n";
import AiHub from "../src/components/AiHub";
import SlideList from "../src/components/SlideList";
import { memoBadges } from "../src/components/ai-hub-view";
import { useAiHostLists } from "../src/components/useAiHostLists";
import { parseMd } from "../src/engine/md-parser";
import { createCollabHost, type CollabHost } from "../src/mcp/host";
import { CollabClient } from "../src/ipc/collab-client";
import { hostDocId } from "./helpers/shared-docs";
import type { useCollab } from "../src/components/useCollab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: CollabHost;
let ai: CollabClient;
let gui: CollabClient;
/** AI の呼び名（許可のハンドル）と、GUI の呼び名（ホストの docId）— ADR-0047 D2 */
let docId: string;
let hostDoc: string;
beforeAll(async () => {
  await i18n.changeLanguage("ja");
  host = await createCollabHost({ port: 0, hostJsonPath: null, requireClientApproval: false });
  ai = new CollabClient({ url: host.url, token: host.token, as: "direct-ai" });
  gui = new CollabClient({ url: host.url, token: host.guiToken });
  await ai.connect();
  await gui.connect();
  const templateBase64 = readFileSync(resolve(__dirname, "fixtures/templates/技術報告_スタンダード水色_全レイアウト見本.pptx")).toString("base64");
  ({ docId } = await ai.callTool<{ docId: string }>("new_project", { templateBase64, markdown: "# 表紙\n\n---\n\n# 現状\n\n- a\n\n---\n\n# 課題\n\n- b" }));
  hostDoc = hostDocId(host);
});
afterAll(async () => {
  await ai.close();
  await gui.close();
  await host.close();
});

const noop = () => {};
function fakeCollab(): ReturnType<typeof useCollab> {
  return {
    available: true, status: "connected", aiActive: true, grants: [{ key: "k", name: "Claude Code", kind: "stdio" }], grantsRead: true,
    start: noop, stop: noop, revoke: async () => {}, callHost: <T,>(n: string, a: Record<string, unknown>) => gui.callTool<T>(n, a),
  } as unknown as ReturnType<typeof useCollab>;
}

async function settle() {
  for (let i = 0; i < 20; i++) await act(async () => new Promise((r) => setTimeout(r, 25)));
}

const collab = fakeCollab();
const thumbs = parseMd("# 表紙\n\n---\n\n# 現状\n\n- a\n\n---\n\n# 課題\n\n- b");
const memoOpened: number[] = [];

/** App と同じ配線: 一覧は 1 つだけ読み、✨ AI パネルとサムネイル一覧の両方に渡す。 */
function Wired({ refreshKey, tabDocId, panel }: { refreshKey: unknown; tabDocId: string | undefined; panel: boolean }) {
  const lists = useAiHostLists(collab.callHost, tabDocId, true, refreshKey);
  return (
    <>
      <SlideList deck={thumbs} template={null} activeIndex={0} onSelect={noop} memos={memoBadges(lists.memos)} onOpenMemo={(i) => memoOpened.push(i)}
        memoDocId={tabDocId} onAddMemo={lists.addMemo} />
      <AiHub open={panel} onClose={noop} onConnected={noop} collab={collab} follow={{ enabled: true, setEnabled: noop }} pendingApprovals={0} hostDocId={tabDocId}
        sharing={{ activeId: "t", canShare: true, share: async () => undefined, titleOf: () => "" }} hasDeck activeSlide={2} selected={new Set([2])} lists={lists} onJump={noop} inApp={<div data-testid="in-app-ai" />}>{null}</AiHub>
    </>
  );
}

function mount(refreshKey: unknown, root: Root, opts: { tabDocId?: string | undefined; panel?: boolean } = {}) {
  const tabDocId = "tabDocId" in opts ? opts.tabDocId : hostDoc;
  return act(async () => root.render(<Wired refreshKey={refreshKey} tabDocId={tabDocId} panel={opts.panel ?? true} />));
}

/** 印の付いたサムネイル: [スライドの index, 読み上げの文言]。 */
const badges = () =>
  [...document.querySelectorAll<HTMLButtonElement>('[data-testid="slide-memo-badge"]')].map((b) => [
    Number(b.closest<HTMLElement>("[data-slide-idx]")?.dataset.slideIdx),
    b.getAttribute("aria-label"),
  ]);

const byTestId = (id: string) => document.querySelector(`[data-testid="${id}"]`);
const buttons = (label: string) => [...document.querySelectorAll("button")].filter((b) => b.textContent?.trim() === label);

describe("ADR-0042 D2: 本物の協働ホストにつないだ ✨ AI パネル", () => {
  it("頼み方の顔 → 依頼メモ → 変更の一覧の顔 → 1 件戻す", async () => {
    localStorage.setItem("slidecraft_ai_noapp_open", "0");
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    await mount(0, root);
    await settle();
    expect(byTestId("ai-hub")?.getAttribute("data-face")).toBe("ready");
    expect(byTestId("ai-focus-line")?.textContent).toContain("3 枚目");
    expect(byTestId("in-app-ai")).toBeNull(); // 「AI アプリなしで使う」は畳まれている
    if (process.env.AIHUB_DUMP) (await import("fs")).writeFileSync(`${process.env.AIHUB_DUMP}.ready.html`, el.innerHTML);

    // 依頼メモを付ける → AI の一覧に出る
    const input = document.querySelector<HTMLInputElement>('input[placeholder*="3 枚目"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "ここを図にしたい");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => buttons("メモを付ける")[0].click());
    await settle();
    expect(byTestId("ai-memo-list")?.textContent).toContain("ここを図にしたい");
    const memos = await ai.callTool<{ memos: Array<{ text: string; slideIndex: number }> }>("list_request_memos", { docId });
    expect(memos.memos).toMatchObject([{ text: "ここを図にしたい", slideIndex: 2 }]);

    // AI が 2 枚を書き換える → 変更の一覧の顔
    await ai.callTool("set_slide_markdown", { docId, index: 1, markdown: "# 現状（AI）\n\n- a2" });
    await ai.callTool("set_slide_markdown", { docId, index: 2, markdown: "# 課題（AI）\n\n- b2" });
    await mount(1, root);
    await settle();
    expect(byTestId("ai-hub")?.getAttribute("data-face")).toBe("changes");
    const rows = [...document.querySelectorAll('[data-testid="ai-change-row"]')];
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining("2 枚目「現状（AI）」を書き換え"), expect.stringContaining("3 枚目「課題（AI）」を書き換え")]);

    // 1 件目だけ戻す → ホストの deck は 2 枚目だけ元に戻り、3 枚目の AI の変更は残る
    await act(async () => (rows[0].querySelector("button:last-of-type") as HTMLButtonElement).click());
    await settle();
    const md = await ai.callTool<string>("get_deck_markdown", { docId });
    expect(md).toContain("# 現状\n");
    expect(md).toContain("課題（AI）");
    expect(document.querySelector('[data-testid="ai-change-row"]')?.textContent).toContain("戻しました");
    // ▸ で変更前後（DiffView）を開く
    const second = document.querySelectorAll('[data-testid="ai-change-row"]')[1];
    await act(async () => (second.querySelector("button") as HTMLButtonElement).click());
    await settle();
    expect(second.textContent).toContain("課題（AI）");
    expect(second.textContent).toMatch(/課題[^（]/); // 変更前の「課題」も見える
    if (process.env.AIHUB_DUMP) (await import("fs")).writeFileSync(process.env.AIHUB_DUMP, el.innerHTML);
    await act(async () => root.unmount());
  });

  it("依頼メモのあるスライドのサムネイルに印が出る（パネルを閉じていても）→ 押すと開く合図 → AI が完了にすると消える", async () => {
    const { memos: before } = await gui.callTool<{ memos: Array<{ memoId: string }> }>("list_request_memos", { docId: hostDoc, includeResolved: true });
    for (const m of before) await gui.callTool("remove_request_memo", { memoId: m.memoId });
    await gui.callTool("add_request_memo", { docId: hostDoc, index: 1, text: "数字を大きく" });
    await gui.callTool("add_request_memo", { docId: hostDoc, index: 1, text: "表にしたい" });
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    await mount(0, root, { panel: false });
    await settle();
    expect(badges()).toEqual([[1, "AI への依頼メモ 2 件"]]);
    const badge = byTestId("slide-memo-badge") as HTMLButtonElement;
    expect(badge.title).toContain("数字を大きく");
    expect(badge.title).toContain("表にしたい");
    await act(async () => badge.click());
    expect(memoOpened).toEqual([1]);

    // AI に共有していない手元のタブへ切り替えた描画で、前の文書の印を 1 度も見せない。戻れば出る。
    await mount(0, root, { panel: false, tabDocId: undefined });
    expect(badges()).toEqual([]);
    await mount(0, root, { panel: false });
    await settle();
    expect(badges()).toHaveLength(1);

    // deck は変わらない（refreshKey 同じ）完了でも、表示中の読み直しで消える
    const { memos } = await ai.callTool<{ memos: Array<{ memoId: string }> }>("list_request_memos", { docId });
    for (const m of memos) await ai.callTool("resolve_request_memo", { memoId: m.memoId });
    await act(async () => new Promise((r) => setTimeout(r, 5200)));
    await settle();
    expect(badges()).toEqual([]);
    await act(async () => root.unmount());
  }, 15000);

  it("サムネイルの 💬 から付けたメモが、印に出て AI の一覧でも読める", async () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    await mount(0, root, { panel: false });
    await settle();
    await act(async () => document.querySelectorAll<HTMLButtonElement>('[data-testid="slide-memo-write"]')[2].click());
    const area = document.querySelector<HTMLTextAreaElement>('[data-testid="slide-memo-composer"] textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area, "出典を足して");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => buttons("メモを付ける")[0].click());
    await settle();
    expect(byTestId("slide-memo-composer")).toBeNull();
    expect(badges()).toEqual([[2, "AI への依頼メモ 1 件"]]);
    const { memos } = await ai.callTool<{ memos: Array<{ text: string; slideIndex: number }> }>("list_request_memos", { docId });
    expect(memos).toMatchObject([{ text: "出典を足して", slideIndex: 2 }]);
    await act(async () => root.unmount());
  });
});
