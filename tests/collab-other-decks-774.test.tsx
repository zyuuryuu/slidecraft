// @vitest-environment jsdom
/**
 * collab-other-decks-774.test.tsx — #774（裁定 A）: 協働中に止めるのは「ホストの doc（AI と共有しているデッキ）」だけ。
 *
 *  1. 編集ロックはタブごと。協働中（collabEditLocked）でも、ホストの doc を映していないタブ（hostDocId なし）は
 *     ロックしない。ホストへ載せている途中（seed 中）は、どのタブが載るか決まっていないので今のタブをロックする。
 *  2. 📝 原稿入力: ホストの doc のタブでは、そのデッキを書き換えず、新しいタブを開いてそこで原稿入力に入る。
 *     新しいタブはロックされないので 確定 まで進められ、ホストの doc は変わらない（#689 の受け入れ基準の残り）。
 *  3. タブを閉じる: ホストの doc でないタブは閉じられる。ホストの doc のタブは閉じず、理由を告げる（無言の no-op をやめる）。
 *  4. タブが替わったら、射影（ホストの deck を GUI に映す仕組み）の向き先も替える。新しく開いたローカルのタブ
 *     （開く・原稿入力）に、ホストの deck が上書きされない。
 *  5. 射影が最初にホストの doc を今のタブへ取り込んだら（GUI に deck が無いまま AI が作った doc）、そのタブを
 *     その doc に結びつける（結びつけないとロックが外れ、ホストを通らない書き換えになる）。
 * ADR-0033（ホストの doc への変更はすべてホスト経由）・ADR-0040（ロックは停止まで解けない）は変えない。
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

describe("#774 1. 編集ロックはタブごと（ホストの doc だけ）", () => {
  const host = makeDoc({ hostDocId: "h1" });
  const local = makeDoc({});
  it("協働中: ホストの doc のタブはロック・ローカルのタブはロックしない", () => {
    expect(docLocked({ collaborating: true, seedPending: false }, host, true)).toBe(true);
    expect(docLocked({ collaborating: true, seedPending: false }, local, true)).toBe(false);
  });
  it("協働中でなければどのタブもロックしない（ADR-0040 D1: ホストが動いているだけでは止めない）", () => {
    expect(docLocked({ collaborating: false, seedPending: false }, host, true)).toBe(false);
  });
  it("seed 中は今のタブをロックする（載せ終わるまでどのタブがホストの doc になるか決まらない）", () => {
    expect(docLocked({ collaborating: true, seedPending: true }, local, true)).toBe(true);
    expect(docLocked({ collaborating: true, seedPending: true }, local, false)).toBe(false); // 裏のタブは載らない
  });
});

// ── 2〜5 は useCollabTabs（App の配線）を偽の collab で動かす ──
interface Probe { tabs: CollabTabs | null }
function TabsHarness(p: { docs: DocState[]; activeId: string; collaborating: boolean; seedPending?: boolean;
  closeDoc: (id: string) => void; linkHostDoc: (id: string, h: string) => void; setActiveHostDoc: (h: string | null) => void;
  notify: (m: string) => void; onTabs: (t: CollabTabs) => void }) {
  const tabs = useCollabTabs({ ...p, seedPending: p.seedPending ?? false });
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
    await mount(<TabsHarness docs={[host, local]} activeId="A" collaborating closeDoc={closeDoc} linkHostDoc={noop} setActiveHostDoc={noop} notify={notify} onTabs={(t) => { probe.tabs = t; }} />);
    act(() => probe.tabs!.handleCloseDoc("B"));
    expect(closeDoc).toHaveBeenCalledWith("B");
    act(() => probe.tabs!.handleCloseDoc("A"));
    expect(closeDoc).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(ja.collab.hostTabCloseBlocked);
  });
  it("協働中でなければホストの doc のタブも閉じる", async () => {
    const closeDoc = vi.fn();
    const probe: Probe = { tabs: null };
    await mount(<TabsHarness docs={[host, local]} activeId="A" collaborating={false} closeDoc={closeDoc} linkHostDoc={noop} setActiveHostDoc={noop} notify={noop} onTabs={(t) => { probe.tabs = t; }} />);
    act(() => probe.tabs!.handleCloseDoc("A"));
    expect(closeDoc).toHaveBeenCalledWith("A");
  });
  it("協働中は、採用を押しても理由を告げる（ホストの doc のタブ）", async () => {
    const notify = vi.fn(), accept = vi.fn();
    const probe: Probe = { tabs: null };
    await mount(<TabsHarness docs={[host, local]} activeId="A" collaborating closeDoc={noop} linkHostDoc={noop} setActiveHostDoc={noop} notify={notify} onTabs={(t) => { probe.tabs = t; }} />);
    expect(probe.tabs!.locked).toBe(true);
    act(() => probe.tabs!.guardAccept(accept)());
    expect(accept).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(ja.collab.acceptBlocked);
  });
  it("ローカルのタブでは採用がそのまま通る", async () => {
    const accept = vi.fn();
    const probe: Probe = { tabs: null };
    await mount(<TabsHarness docs={[host, local]} activeId="B" collaborating closeDoc={noop} linkHostDoc={noop} setActiveHostDoc={noop} notify={noop} onTabs={(t) => { probe.tabs = t; }} />);
    expect(probe.tabs!.locked).toBe(false);
    act(() => probe.tabs!.guardAccept(accept)());
    expect(accept).toHaveBeenCalledTimes(1);
  });
});

describe("#774 4. タブが替わったら射影の向き先も替える", () => {
  const host = makeDoc({ id: "A", hostDocId: "h1" });
  const local = makeDoc({ id: "B" });
  it("起動直後は触らない → ローカルへ替えたら止める（null）→ ホストの doc へ戻ったらその doc", async () => {
    const setActiveHostDoc = vi.fn();
    const probe: Probe = { tabs: null };
    const el = (activeId: string, docs = [host, local]) => (
      <TabsHarness docs={docs} activeId={activeId} collaborating closeDoc={noop} linkHostDoc={noop} setActiveHostDoc={setActiveHostDoc} notify={noop} onTabs={(t) => { probe.tabs = t; }} />
    );
    await mount(el("A"));
    expect(setActiveHostDoc).not.toHaveBeenCalled(); // 起動直後の自動の取り込み（adopt）を止めない
    await act(async () => root!.render(el("B")));
    expect(setActiveHostDoc).toHaveBeenLastCalledWith(null);
    await act(async () => root!.render(el("A")));
    expect(setActiveHostDoc).toHaveBeenLastCalledWith("h1");
    // 開く／原稿入力で新しいタブが今のタブになった（タブの切り替えを通らない経路）→ 止める
    const fresh = makeDoc({ id: "C" });
    await act(async () => root!.render(el("C", [host, local, fresh])));
    expect(setActiveHostDoc).toHaveBeenLastCalledWith(null);
  });
});

describe("#774 5. 取り込んだ doc に今のタブを結びつける", () => {
  it("今のタブがどの doc も映していない → 結ぶ／既に映している → 結び直さない", async () => {
    const linkHostDoc = vi.fn();
    const probe: Probe = { tabs: null };
    const local = makeDoc({ id: "B" });
    await mount(<TabsHarness docs={[local]} activeId="B" collaborating closeDoc={noop} linkHostDoc={linkHostDoc} setActiveHostDoc={noop} notify={noop} onTabs={(t) => { probe.tabs = t; }} />);
    act(() => probe.tabs!.onHostDeckApplied("h9", true));
    expect(linkHostDoc).toHaveBeenCalledWith("B", "h9");
    const host = makeDoc({ id: "A", hostDocId: "h1" });
    await act(async () => root!.render(<TabsHarness docs={[host]} activeId="A" collaborating closeDoc={noop} linkHostDoc={linkHostDoc} setActiveHostDoc={noop} notify={noop} onTabs={(t) => { probe.tabs = t; }} />));
    act(() => probe.tabs!.onHostDeckApplied("h1", true));
    expect(linkHostDoc).toHaveBeenCalledTimes(1);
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

describe("#774 文言: 帯は「このデッキで止まっているもの」と「新しいタブで使えるもの」を言う", () => {
  it("ja / en", () => {
    for (const w of ["追加", "削除", "複製", "並べ替え", "テンプレート", "一括", "提案", "閉じる", "停止まで", "原稿", "開く", "新しいタブ"]) {
      expect(ja.collabPanel.lockedNotice, w).toContain(w);
    }
    for (const w of ["adding", "deleting", "duplicating", "reordering", "templates", "bulk", "suggestions", "closing", "until you Stop", "draft", "Open", "new tab"]) {
      expect(en.collabPanel.lockedNotice, w).toContain(w);
    }
    for (const k of ["hostTabCloseBlocked", "acceptBlocked"] as const) {
      expect(ja.collab[k]).toBeTruthy();
      expect(en.collab[k]).toBeTruthy();
    }
    expect(ja.app.draftGateNewTab).toContain("新しいタブ");
    expect(en.app.draftGateNewTab).toContain("new tab");
  });
});
