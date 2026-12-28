// @vitest-environment jsdom
/**
 * unsaved-check-1033.test.tsx — #1033: 保存していない資料があるときだけ、閉じる前に聞く。
 *  1. isUnsaved: 最後に保存・読み込みした中身（deck ＋テンプレ）と今の中身を比べる。取り消しで元に戻れば「保存済み」。
 *  2. 閉じる流れ（useCloseGuard）: 保存する・保存しない・キャンセル。保存の窓でやめた・失敗したときは閉じない。
 *  3. ウィンドウ（デスクトップ）は onCloseRequested、ブラウザは beforeunload。
 *  4. macOS の終了（⌘Q・Dock・ログアウト）は OS が返事を待っている: 閉じないと決まったら必ず知らせる。
 */
import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import "../src/i18n";
import ja from "../src/i18n/locales/ja.json";
import { parseMd } from "../src/engine/md-parser";
import type { DeckIR } from "../src/engine/slide-schema";
import type { TemplateData } from "../src/engine/template-loader";
import { documentReducer, makeDoc, useDocumentStore, type DocState } from "../src/components/useDocumentStore";
import { isUnsaved, savedByHost } from "../src/components/unsaved";
import { useCloseGuard, type CloseGuard } from "../src/components/useCloseGuard";
import SaveBeforeCloseDialog from "../src/components/SaveBeforeCloseDialog";

const MD = "# 計画\n\n- 一つ目\n\n---\n\n# 予算\n\n- 二つ目\n";
const tpl = { layouts: [] } as unknown as TemplateData;
const hist = (present: DeckIR | null) => ({ past: [], present, future: [], lastTs: 0 });
const docOf = (md: string, extra: Partial<DocState> = {}) => makeDoc({ history: hist(parseMd(md)), templateData: tpl, title: "計画", ...extra });
const savedAs = (d: DocState): DocState => ({ ...d, saved: { deck: d.history.present, templateData: d.templateData } });

describe("#1033 1. isUnsaved", () => {
  it("空の資料は聞かない・作っただけの資料は未保存", () => {
    expect(isUnsaved(makeDoc({ templateData: tpl }))).toBe(false);
    expect(isUnsaved(docOf(MD))).toBe(true);
  });
  it("保存した中身のままなら保存済み。変えると未保存、取り消すと保存済みに戻る", () => {
    const d = savedAs(docOf(MD));
    expect(isUnsaved(d)).toBe(false);
    const edit = { type: "history", action: { type: "set", next: parseMd(MD.replace("二つ目", "三つ目")), mode: "commit", ts: 1, coalesceMs: 0 } } as const;
    let s = documentReducer({ docs: [d], activeId: d.id }, edit);
    expect(isUnsaved(s.docs[0])).toBe(true);
    s = documentReducer(s, { type: "history", action: { type: "undo" } });
    expect(isUnsaved(s.docs[0])).toBe(false);
  });
  it("原稿を開いて何も変えずに確定しても未保存にしない（行番号だけの違いは中身ではない）", () => {
    const d = savedAs(docOf(MD));
    expect(isUnsaved({ ...d, history: hist(parseMd("\n\n" + MD)) })).toBe(false);
  });
  it("テンプレートを替えたら未保存", () => {
    expect(isUnsaved({ ...savedAs(docOf(MD)), templateData: { layouts: [] } as unknown as TemplateData })).toBe(true);
  });
  it("読み取れない原稿を書きかけのままなら未保存", () => {
    expect(isUnsaved(makeDoc({ mdText: "# a\n```diagram\n:", parseError: "bad yaml" }))).toBe(true);
    expect(isUnsaved(makeDoc({ mdText: " ", parseError: "x" }))).toBe(false);
  });
});

describe("#1033 1b. 共有中の資料を AI アプリが保存したか", () => {
  it("dirty が消えていれば保存済み。こちらが載せたまま変わっていない資料は、ホストの言い分では決めない", () => {
    expect(savedByHost({ docId: "h", dirty: false, rev: 0 }, undefined)).toBe(true);
    expect(savedByHost({ docId: "h", dirty: true, rev: 2 }, undefined)).toBe(false);
    expect(savedByHost({ docId: "h", dirty: false, rev: 0 }, "h")).toBe(false);
    expect(savedByHost({ docId: "h", dirty: false, rev: 3 }, "h")).toBe(true);
    expect(savedByHost(undefined, "h")).toBe(false);
  });
});

// ── 2・3: 本物の store と dialog を組み、保存だけ偽物にする ──
const closeHandlers: Array<(e: { preventDefault: () => void }) => Promise<void>> = [];
const destroy = vi.fn(async () => {});
const env = vi.hoisted(() => ({ tauri: true }));
vi.mock("../src/ipc/commands", async (orig) => ({ ...(await orig<object>()), runningInTauri: () => env.tauri }));
const quit = vi.hoisted(() => ({ bringToFront: vi.fn(async () => {}), quitCancelled: vi.fn(async () => {}) }));
vi.mock("../src/ipc/app-quit", () => quit);
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    onCloseRequested: async (h: (e: { preventDefault: () => void }) => Promise<void>) => { closeHandlers.push(h); return () => { closeHandlers.splice(closeHandlers.indexOf(h), 1); }; },
    destroy,
  }),
}));

type Store = ReturnType<typeof useDocumentStore>;
let store: Store, guard: CloseGuard;
const saveDoc = vi.fn<(d: DocState) => Promise<boolean>>();
const readShared = vi.fn<(d: DocState) => Promise<DocState>>();
const notify = vi.fn();
function Harness() {
  const s = useDocumentStore({ templateData: tpl });
  const g = useCloseGuard({ docs: s.docs, closeDoc: s.closeDoc, markSaved: s.markSaved, saveDoc, readShared, notify });
  useEffect(() => { store = s; guard = g; });
  return <SaveBeforeCloseDialog ask={g.ask} onAnswer={g.answer} />;
}
let root: Root | null = null;
async function mount() {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(<Harness />));
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
beforeEach(() => { env.tauri = true; quit.bringToFront.mockClear(); quit.quitCancelled.mockClear(); destroy.mockClear(); saveDoc.mockReset().mockResolvedValue(true); readShared.mockReset().mockRejectedValue(new Error("no answer")); notify.mockClear(); });
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = null; document.body.innerHTML = ""; closeHandlers.length = 0; });

const openUnsaved = (title: string, extra: object = {}) => act(async () => { store.openDoc({ deck: parseMd(MD), templateData: tpl, title, ...extra }); });
const dialog = () => document.querySelector("[role=dialog]");
const press = (label: string) => act(async () => { [...document.querySelectorAll("button")].find((b) => b.textContent === label)!.click(); });
/** ウィンドウの × を押す。戻り値 = アプリが閉じるのを止めたか。 */
async function closeWindow() {
  const preventDefault = vi.fn();
  await act(async () => { void closeHandlers[0]({ preventDefault }); await new Promise((r) => setTimeout(r, 0)); });
  return preventDefault;
}
const L = ja.closeGuard;

describe("#1033 2. ウィンドウを閉じる", () => {
  it("未保存が無ければ聞かずに閉じる", async () => {
    await mount();
    await openUnsaved("A", { filePath: "a.scft" }); // ファイルから開いた＝保存済み
    await closeWindow();
    expect(dialog()).toBeNull();
    expect(destroy).toHaveBeenCalledTimes(1);
  });
  it("キャンセル・Esc では閉じず、中身も残る", async () => {
    await mount();
    await openUnsaved("A");
    expect((await closeWindow())).toHaveBeenCalled();
    expect(dialog()!.textContent).toContain("A");
    await press(L.cancel);
    expect(dialog()).toBeNull();
    await closeWindow();
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(dialog()).toBeNull();
    expect(destroy).not.toHaveBeenCalled();
    expect(store.docs.at(-1)!.history.present!.slides).toHaveLength(2);
  });
  it("保存しない → 保存せずに閉じる", async () => {
    await mount();
    await openUnsaved("A");
    await closeWindow();
    await press(L.discard);
    expect(saveDoc).not.toHaveBeenCalled();
    expect(destroy).toHaveBeenCalledTimes(1);
  });
  it("保存する → 保存が終わってから閉じる。保存の窓でやめたら閉じない", async () => {
    await mount();
    await openUnsaved("A");
    saveDoc.mockResolvedValueOnce(false);
    await closeWindow();
    await press(L.save);
    expect(destroy).not.toHaveBeenCalled();
    expect(isUnsaved(store.docs.at(-1)!)).toBe(true);
    await closeWindow();
    await press(L.save);
    expect(destroy).toHaveBeenCalledTimes(1);
  });
  it("保存に失敗したら閉じずに知らせる", async () => {
    await mount();
    await openUnsaved("A");
    saveDoc.mockRejectedValueOnce(new Error("disk full"));
    await closeWindow();
    await press(L.save);
    expect(destroy).not.toHaveBeenCalled();
    expect(notify.mock.calls[0][0]).toContain("disk full");
  });
  it("未保存が 2 つなら 1 つずつ聞き、2 つ目でやめたら閉じない。1 つ目の保存は残る", async () => {
    await mount();
    await openUnsaved("A");
    await openUnsaved("B");
    await closeWindow();
    expect(dialog()!.textContent).toContain("A");
    await press(L.save);
    expect(dialog()!.textContent).toContain("B");
    await press(L.cancel);
    expect(destroy).not.toHaveBeenCalled();
    expect(store.docs.map(isUnsaved)).toEqual([false, false, true]); // 空の最初のタブ・A・B
  });
  it("聞いている間にもう一度閉じても、窓は 1 つのまま", async () => {
    await mount();
    await openUnsaved("A");
    await closeWindow();
    expect((await closeWindow())).toHaveBeenCalled();
    expect(document.querySelectorAll("[role=dialog]")).toHaveLength(1);
    await press(L.discard);
    expect(destroy).toHaveBeenCalledTimes(1);
  });
  it("AI アプリが保存した共有中の資料は聞かない。確かめられなければ聞く", async () => {
    await mount();
    await openUnsaved("AI");
    await act(async () => store.linkHostDoc(store.activeId, "h1"));
    await closeWindow();
    expect(dialog()).not.toBeNull();
    await press(L.cancel);
    readShared.mockImplementation(async (d) => savedAs(d));
    await closeWindow();
    expect(readShared.mock.lastCall![0].hostDocId).toBe("h1");
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});

describe("#1033 4. 終了を待っている OS への返事", () => {
  it("閉じるときは知らせない・聞かないときはウィンドウを前に出さない", async () => {
    await mount();
    await openUnsaved("A", { filePath: "a.scft" });
    await closeWindow();
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(quit.bringToFront).not.toHaveBeenCalled();
    expect(quit.quitCancelled).not.toHaveBeenCalled();
  });
  it("聞くときは前に出し、答えるまで返事をしない。キャンセルで 1 回だけ知らせる", async () => {
    await mount();
    await openUnsaved("A");
    await closeWindow();
    expect(quit.bringToFront).toHaveBeenCalledTimes(1);
    expect(quit.quitCancelled).not.toHaveBeenCalled();
    await press(L.cancel);
    expect(quit.quitCancelled).toHaveBeenCalledTimes(1);
  });
  it("保存の窓でやめた・保存に失敗した・閉じる処理が失敗したときも知らせる", async () => {
    await mount();
    await openUnsaved("A");
    saveDoc.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("disk full"));
    for (const n of [1, 2]) {
      await closeWindow();
      await press(L.save);
      expect(quit.quitCancelled).toHaveBeenCalledTimes(n);
    }
    destroy.mockRejectedValueOnce(new Error("no window"));
    let failure: unknown;
    await act(async () => { closeHandlers[0]({ preventDefault: vi.fn() }).catch((e: unknown) => { failure = e; }); await new Promise((r) => setTimeout(r, 0)); });
    await press(L.discard);
    expect(failure).toEqual(new Error("no window"));
    expect(quit.quitCancelled).toHaveBeenCalledTimes(3);
  });
  it("タブを閉じる確認が出ている間の終了は、待たせずに取り消す", async () => {
    await mount();
    await openUnsaved("A");
    await act(async () => guard.requestCloseDoc(store.activeId));
    expect(quit.bringToFront).not.toHaveBeenCalled();
    await closeWindow();
    expect(quit.quitCancelled).toHaveBeenCalledTimes(1);
    expect(quit.bringToFront).toHaveBeenCalledTimes(1); // 出ている確認を見せる
    await press(L.cancel);
    expect(destroy).not.toHaveBeenCalled();
    expect(quit.quitCancelled).toHaveBeenCalledTimes(1);
  });
});

describe("#1033 2b. タブを閉じる", () => {
  it("未保存のタブは聞いてから閉じる・保存済みはそのまま閉じる", async () => {
    await mount();
    await openUnsaved("A");
    await openUnsaved("B", { filePath: "b.scft" });
    const [, a, b] = store.docs;
    await act(async () => guard.requestCloseDoc(b.id));
    expect(store.docs.map((d) => d.title)).not.toContain("B");
    await act(async () => guard.requestCloseDoc(a.id));
    await press(L.cancel);
    expect(store.docs.map((d) => d.title)).toContain("A");
    await act(async () => guard.requestCloseDoc(a.id));
    await press(L.discard);
    expect(store.docs.map((d) => d.title)).not.toContain("A");
    expect(destroy).not.toHaveBeenCalled();
  });
});

describe("#1033 3. ページを離れる（ブラウザ・再読み込み）", () => {
  const leave = () => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
  it("未保存があるときだけブラウザの確認を出す", async () => {
    env.tauri = false;
    await mount();
    expect(closeHandlers).toHaveLength(0);
    expect(leave()).toBe(false);
    await openUnsaved("A");
    expect(leave()).toBe(true);
    await act(async () => store.markSaved(store.activeId, { deck: store.deck, templateData: store.templateData }));
    expect(leave()).toBe(false);
  });
});
