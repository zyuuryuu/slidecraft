// @vitest-environment jsdom
/**
 * collab-other-decks-774.test.tsx — #774（裁定 A）: 協働中に止めるのは「ホストの doc（AI と共有しているデッキ）」だけ。
 *
 *  1. 編集ロックはタブごと。AI と共有している資料のタブ（hostDocId あり）だけをロックする（ADR-0047 D5）。
 *  2. 📝 原稿入力: 共有中のタブでは、そのデッキを書き換えず、新しいタブを開いてそこで原稿入力に入る。
 *     新しいタブはロックされないので 確定 まで進められ、共有中の資料は変わらない（#689 の受け入れ基準の残り）。
 *  3. タブを閉じる: 共有していないタブは閉じられる。共有中のタブは閉じず、理由を告げる（無言の no-op をやめる）。
 *  4. タブが替わったら・共有を始めた／終えたら、射影（ホストの deck を GUI に映す仕組み）の向き先も替える。
 *     ローカルのタブに、ホストの deck が上書きされない。
 * 本物のホストとの通しは tests/collab-docs-live.test.tsx。ADR-0033（ホストの doc への変更はすべてホスト経由）は変えない。
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import "../src/i18n";
import ja from "../src/i18n/locales/ja.json";
import en from "../src/i18n/locales/en.json";
import { docLocked } from "../src/components/collab-tab-lock";
import { useCollabTabs, type CollabTabs } from "../src/components/useCollabTabs";
import { useDeckController } from "../src/components/useDeckController";
import { makeDoc, type DocState } from "../src/components/useDocumentStore";
import type { DeckIR } from "../src/engine/slide-schema";
import { parseMd } from "../src/engine/md-parser";

const noop = () => {};
let root: Root | null = null;
async function mount(node: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(node));
}
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("#774 1. 編集ロックはタブごと（共有中の資料だけ）", () => {
  it("共有中のタブはロック・ローカルのタブはロックしない", () => {
    expect(docLocked(makeDoc({ hostDocId: "h1" }))).toBe(true);
    expect(docLocked(makeDoc({}))).toBe(false);
    expect(docLocked(undefined)).toBe(false);
  });
});

// ── 3〜4 は useCollabTabs（App の配線）を偽の collab で動かす ──
const SELECTED = new Set([0]);
interface Probe { tabs: CollabTabs | null }
function TabsHarness(p: { docs: DocState[]; activeId: string; closeDoc: (id: string) => void; setActiveHostDoc: (h: string | null) => void;
  notify: (m: string) => void; onTabs: (t: CollabTabs) => void }) {
  const tabs = useCollabTabs({ ...p, activeSlide: 0, selected: SELECTED, reportFocus: noop });
  const { onTabs } = p;
  useEffect(() => onTabs(tabs));
  return null;
}

describe("#774 3. タブを閉じる", () => {
  const host = makeDoc({ id: "A", hostDocId: "h1" });
  const local = makeDoc({ id: "B" });
  it("協働中: ローカルのタブは閉じる・ホストの doc のタブは閉じずに理由を告げる", async () => {
    const closeDoc = vi.fn(), notify = vi.fn();
    const probe: Probe = { tabs: null };
    await mount(<TabsHarness docs={[host, local]} activeId="A" closeDoc={closeDoc} setActiveHostDoc={noop} notify={notify} onTabs={(t) => { probe.tabs = t; }} />);
    act(() => probe.tabs!.handleCloseDoc("B"));
    expect(closeDoc).toHaveBeenCalledWith("B");
    act(() => probe.tabs!.handleCloseDoc("A"));
    expect(closeDoc).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(ja.collab.hostTabCloseBlocked);
  });
  it("協働中は、採用を押しても理由を告げる（ホストの doc のタブ）", async () => {
    const notify = vi.fn(), accept = vi.fn();
    const probe: Probe = { tabs: null };
    await mount(<TabsHarness docs={[host, local]} activeId="A" closeDoc={noop} setActiveHostDoc={noop} notify={notify} onTabs={(t) => { probe.tabs = t; }} />);
    expect(probe.tabs!.locked).toBe(true);
    act(() => probe.tabs!.guardAccept(accept)());
    expect(accept).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(ja.collab.acceptBlocked);
  });
  it("ローカルのタブでは採用がそのまま通る", async () => {
    const accept = vi.fn();
    const probe: Probe = { tabs: null };
    await mount(<TabsHarness docs={[host, local]} activeId="B" closeDoc={noop} setActiveHostDoc={noop} notify={noop} onTabs={(t) => { probe.tabs = t; }} />);
    expect(probe.tabs!.locked).toBe(false);
    act(() => probe.tabs!.guardAccept(accept)());
    expect(accept).toHaveBeenCalledTimes(1);
  });
});

describe("#774 4. タブが替わったら射影の向き先も替える", () => {
  const host = makeDoc({ id: "A", hostDocId: "h1" });
  const local = makeDoc({ id: "B" });
  it("ローカルへ替えたら止める（null）→ 共有中のタブへ戻ったらその doc → 共有を終えたら止める", async () => {
    const setActiveHostDoc = vi.fn();
    const probe: Probe = { tabs: null };
    const el = (activeId: string, docs = [host, local]) => (
      <TabsHarness docs={docs} activeId={activeId} closeDoc={noop} setActiveHostDoc={setActiveHostDoc} notify={noop} onTabs={(t) => { probe.tabs = t; }} />
    );
    await mount(el("A"));
    expect(setActiveHostDoc).toHaveBeenLastCalledWith("h1");
    await act(async () => root!.render(el("B")));
    expect(setActiveHostDoc).toHaveBeenLastCalledWith(null);
    await act(async () => root!.render(el("A")));
    expect(setActiveHostDoc).toHaveBeenLastCalledWith("h1");
    // タブはそのままで、共有だけが終わる・始まる
    await act(async () => root!.render(el("A", [makeDoc({ id: "A" }), local])));
    expect(setActiveHostDoc).toHaveBeenLastCalledWith(null);
    await act(async () => root!.render(el("A")));
    expect(setActiveHostDoc).toHaveBeenLastCalledWith("h1");
    // 開く／原稿入力で新しいタブが今のタブになった（タブの切り替えを通らない経路）→ 止める
    const fresh = makeDoc({ id: "C" });
    await act(async () => root!.render(el("C", [host, local, fresh])));
    expect(setActiveHostDoc).toHaveBeenLastCalledWith(null);
  });
});

// ── 2. 原稿入力: useDeckController を動かす（App がタブごとのロックを editLockedRef へ写すのを手で再現）──
type Ctl = ReturnType<typeof useDeckController>;
function CtlHarness({ onCtl }: { onCtl: (c: Ctl) => void }) {
  const c = useDeckController();
  useEffect(() => onCtl(c));
  return null;
}

describe("#774 2. 協働中の 📝 原稿入力は新しいタブで", () => {
  const hostDeck: DeckIR = parseMd("# AI と共有中のデッキ");
  it("ホストの doc は変わらず、新しいタブで原稿入力 → 確定 までできる", async () => {
    vi.useFakeTimers();
    const probe: { c: Ctl | null } = { c: null };
    await mount(<CtlHarness onCtl={(c) => { probe.c = c; }} />);
    const hostTab = probe.c!.activeId;
    act(() => { probe.c!.setDeck(hostDeck, "silent"); probe.c!.linkHostDoc(hostTab, "h1"); });
    probe.c!.editLockedRef.current = true; // App: 協働中・今のタブはホストの doc
    act(() => probe.c!.handleEnterImport());
    expect(probe.c!.docs).toHaveLength(2);
    expect(probe.c!.activeId).not.toBe(hostTab);
    expect(probe.c!.subMode).toBe("import");
    expect(probe.c!.docs.find((d) => d.id === hostTab)!.history.present).toBe(hostDeck);
    expect(probe.c!.docs.find((d) => d.id === hostTab)!.subMode).toBe("edit");

    probe.c!.editLockedRef.current = false; // App: 新しいタブはホストの doc を映さない → ロックしない
    act(() => probe.c!.handleEditorChange("# 新しいデッキ\n\n---\n\n## 2 枚目\n\n- 項目"));
    await act(async () => { vi.advanceTimersByTime(400); });
    expect(probe.c!.deck).not.toBeNull();
    act(() => probe.c!.handleStartEditing());
    expect(probe.c!.subMode).toBe("edit");
    expect(probe.c!.deck!.slides.length).toBeGreaterThan(0);
    expect(probe.c!.docs.find((d) => d.id === hostTab)!.history.present).toBe(hostDeck); // ホストの doc は不変
  });

  it("協働中でなければ、今までどおり今のタブで原稿入力に入る（タブは増えない）", async () => {
    const probe: { c: Ctl | null } = { c: null };
    await mount(<CtlHarness onCtl={(c) => { probe.c = c; }} />);
    act(() => probe.c!.handleEnterImport());
    expect(probe.c!.docs).toHaveLength(1);
    expect(probe.c!.subMode).toBe("import");
  });
});

// 帯は、共有中に画面から消える・黙って効かない操作を並べる。押したときに理由が出るもの（閉じる・提案をまとめて採用・
// 原稿入力）は、その場の文が言う。タブの並びは資料が 1 つのとき出ないので、文言では「タブ」と言わない（0.7.0 の UAT）。
describe("#774 文言: 帯は「この資料で止まっているもの」、押したときの文は「なぜ止まるか・どうすればよいか」を言う", () => {
  it("ja / en", () => {
    for (const w of ["追加", "削除", "複製", "並べ替え", "画像の貼り付け・移動", "テンプレート", "一括", "共有を終了するまで"]) {
      expect(ja.collabPanel.lockedNotice, w).toContain(w);
    }
    for (const w of ["add", "delete", "duplicate", "reorder", "paste or move images", "template", "bulk", "Until you stop sharing"]) {
      expect(en.collabPanel.lockedNotice, w).toContain(w);
    }
    for (const k of ["hostTabCloseBlocked", "acceptBlocked"] as const) {
      expect(ja.collab[k]).toMatch(/AI と共有中のため.*先に共有を終了してください/);
      expect(en.collab[k]).toMatch(/shared with an AI.*Stop sharing it first/);
    }
    expect(ja.collab.hostTabCloseBlocked).toContain("閉じられません");
    expect(en.collab.hostTabCloseBlocked).toContain("closed");
    expect(ja.collab.acceptBlocked).toContain("提案をまとめて採用");
    expect(en.collab.acceptBlocked).toContain("suggestions");
    expect(ja.app.draftGateNewTab).toMatch(/AI と共有中.*別の資料/);
    expect(en.app.draftGateNewTab).toMatch(/shared with an AI.*separate deck/);
    for (const d of [ja, en]) {
      for (const text of [d.collabPanel.lockedNotice, d.collab.hostTabCloseBlocked, d.collab.acceptBlocked, d.app.draftGateNewTab]) {
        expect(text).not.toMatch(/タブ|\btabs?\b/i);
      }
    }
  });
});
