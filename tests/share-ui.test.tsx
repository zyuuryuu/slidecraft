// @vitest-environment jsdom
/**
 * share-ui.test.tsx — #1008 段階 2（ADR-0047 D2・D9）: 利用者が資料を渡す画面の部品。
 *  1. 「AI に共有」: 渡す文と、Claude で開く／文をコピー。使われた・期限が過ぎた・タブを替えた文は消える。
 *  2. AI からの依頼のダイアログ: 理由は AI の言葉として出す。初期の選択は「渡さない」。閉じる・Esc も渡さない。
 *  3. アプリの許可のダイアログ: 「開いている資料も」は初めは外れていて、別の依頼に持ち越さない。
 *  4. 許可の一覧: アプリの下に、使える資料を 1 件ずつ取り消せる形で出す。
 *  5. Claude のどちらのアプリを開くか。
 * 本物のホストとの通しは tests/collab-docs-live.test.tsx。
 */
import AiChangeList from "../src/components/AiChangeList";
import DocTabs from "../src/components/DocTabs";
import type { DocState } from "../src/components/useDocumentStore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../src/i18n";
import ja from "../src/i18n/locales/ja.json";
import en from "../src/i18n/locales/en.json";
import AiAppAsks from "../src/components/AiAppAsks";
import CollabApprovalDialog from "../src/components/CollabApprovalDialog";
import DocumentRequestDialog from "../src/components/DocumentRequestDialog";
import { GrantRows } from "../src/components/CollabSetup";
import { shareApp } from "../src/components/connect-view";
import type { AiHostLists } from "../src/components/useAiHostLists";
import type { AiAppPlan } from "../src/ipc/ai-apps";
import type { PermissionView, SharingView } from "../src/mcp/host-sharing";

const opened = vi.hoisted(() => [] as string[]);
vi.mock("../src/ipc/app-link", async (orig) => ({ ...(await orig<object>()), openAppLink: async (u: string) => { opened.push(u); return true; } }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const noop = () => {};
let root: Root;
let el: HTMLElement;
beforeEach(async () => {
  await i18n.changeLanguage("ja");
  localStorage.clear();
  opened.length = 0;
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
});
afterEach(async () => {
  await act(async () => root.unmount());
  el.remove();
  vi.useRealTimers();
});
const show = (node: ReactElement) => act(async () => root.render(node));
const id = (x: string) => el.querySelector<HTMLElement>(`[data-testid="${x}"]`);
const button = (label: string) => [...el.querySelectorAll("button")].find((b) => b.textContent === label);
const click = (b: HTMLElement | null | undefined) => act(async () => b!.click());

const permission: PermissionView = { id: "p1", app: "k1", name: "claude-code", version: "2.1", docId: "h1", issuedAt: 0, lastUsedAt: 0, label: "claude-code", twoUsers: false };

describe("1. 「AI に共有」", () => {
  const lists = { changes: [], memos: [], error: null } as unknown as AiHostLists;
  const text = "SlideCraft の資料『報告』を使ってください。共有コード: share_x";
  const share = vi.fn(async () => ({ tabId: "t", text, expiresAt: Date.now() + 600_000 }));
  const column = (doc?: SharingView["documents"][number], activeId = "t", canShare = true) => (
    <AiAppAsks lists={lists} hostDocId={doc?.docId} compact={!!doc} activeSlide={0} selected={new Set([0])}
      share={{ sharing: { activeId, canShare, share }, doc, appNames: ["claude-code"] }} />
  );
  const waiting = { docId: "h1", permissions: [], reserved: 1 };
  const used = { docId: "h1", permissions: [permission], reserved: 0 };

  it("押すと、渡す文と「開く」「文をコピー」が出る。開くと文が入力欄に入る。使われたら消えて、使える AI の名前が出る", async () => {
    await show(column());
    expect(id("share-state")!.textContent).toBe(ja.shareAi.notShared);
    await click(id("share-doc"));
    expect(id("share-ticket")!.textContent).toContain(text);
    expect(id("share-ticket")!.textContent).toContain("機密"); // 渡す前に読める所で、道具を切るよう言う（ADR-0047 D9）
    await click(button("Claude Code を開く") ?? [...id("share-ticket")!.querySelectorAll("button")][0]);
    expect(opened).toEqual([`claude-cli://open?q=${encodeURIComponent(text)}`]);
    await show(column(waiting));
    expect(id("share-ticket")).not.toBeNull();
    await show(column(used));
    expect(id("share-ticket")).toBeNull();
    expect(id("share-state")!.textContent).toBe("使用できる AI: claude-code");
  });

  it("もう使える AI がいるときの「別の会話にも共有」は、頼み方と一緒に畳んである", async () => {
    await show(column(used));
    expect(id("share-doc")).toBeNull();
    await click([...el.querySelectorAll("button")].find((b) => b.textContent!.includes(ja.aiHub.asksAndShareTitle)));
    expect(id("share-doc")!.textContent).toBe(ja.shareAi.shareAgain);
    await click(id("share-doc"));
    expect(id("share-ticket")).not.toBeNull();
  });

  it("期限が過ぎた・別のタブに替えた文は残さない。スライドの無い資料では押せない", async () => {
    await show(column());
    await click(id("share-doc"));
    await show(column(undefined, "other"));
    expect(id("share-ticket")).toBeNull();
    share.mockResolvedValueOnce({ tabId: "t", text, expiresAt: Date.now() + 40 });
    await show(column());
    await click(id("share-doc"));
    await act(async () => new Promise((r) => setTimeout(r, 80)));
    expect(id("share-ticket")).toBeNull();
    await show(column(undefined, "t", false));
    expect(id("share-doc")).toBeNull();
  });
});

describe("2. AI からの依頼", () => {
  const request = { requestId: "r1", app: "k1", name: "claude-code", version: "2.1", reason: "表紙を直す" };
  const tabs = [{ id: "a", title: "前の資料" }, { id: "b", title: "裏の資料" }];
  it("理由は「AI が記載した理由」として出す。初期の選択は「渡さない」。前の資料が選ばれていて、別のタブも選べる", async () => {
    const onAnswer = vi.fn();
    await show(<DocumentRequestDialog request={request} tabs={tabs} onAnswer={onAnswer} />);
    expect(el.textContent).toContain(ja.docRequest.reasonLabel);
    expect(el.textContent).toContain("表紙を直す");
    expect(document.activeElement?.textContent).toBe(ja.docRequest.deny);
    const pick = id("doc-request-pick") as HTMLSelectElement;
    expect(pick.value).toBe("a");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(pick, "b");
      pick.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click(button(ja.docRequest.allow));
    expect(onAnswer.mock.calls).toEqual([["r1", "b"]]);
    // 次の依頼は、また前の資料から
    await show(<DocumentRequestDialog request={{ ...request, requestId: "r2" }} tabs={tabs} onAnswer={onAnswer} />);
    expect((id("doc-request-pick") as HTMLSelectElement).value).toBe("a");
  });
  it("閉じる・Esc・渡さない は、どれも渡さない。渡せる資料が無ければ許可のボタンを出さない", async () => {
    const onAnswer = vi.fn();
    await show(<DocumentRequestDialog request={request} tabs={[]} onAnswer={onAnswer} />);
    expect(el.textContent).toContain(ja.docRequest.none);
    expect(button(ja.docRequest.allow)).toBeUndefined();
    await click(button(ja.docRequest.deny));
    await click(el.querySelector<HTMLElement>(`[aria-label="${ja.docRequest.closeIsDeny}"]`));
    await act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(onAnswer.mock.calls).toEqual([["r1", null], ["r1", null], ["r1", null]]);
  });
});

describe("3. アプリの許可と一緒に、開いている資料も", () => {
  const req = (requestId: string) => ({ requestId, name: "claude-code", version: "2.1", fingerprint: "f", kind: "adapter" as const });
  const tab = { id: "a", title: "前の資料" };
  it("初めは外れている。付けて許可すると資料も渡し、次の依頼には持ち越さない", async () => {
    const onDecide = vi.fn();
    const dialog = (r: string) => <CollabApprovalDialog request={req(r) as never} waiting={1} openTab={tab} onDecide={onDecide} />;
    await show(dialog("r1"));
    const box = id("approve-with-doc") as HTMLInputElement;
    expect(box.checked).toBe(false);
    await click(button(ja.collabApproval.allow));
    await click(box);
    await click(button(ja.collabApproval.allow));
    await click(button(ja.collabApproval.deny));
    expect(onDecide.mock.calls).toEqual([["r1", "allow", undefined], ["r1", "allow", "a"], ["r1", "deny", undefined]]);
    await show(dialog("r2"));
    expect((id("approve-with-doc") as HTMLInputElement).checked).toBe(false);
  });
  it("開いている資料が無ければ、その行を出さない", async () => {
    await show(<CollabApprovalDialog request={req("r1") as never} waiting={1} onDecide={noop} />);
    expect(id("approve-with-doc")).toBeNull();
  });
});

describe("4. 許可の一覧", () => {
  it("アプリの下に、そのアプリが使える資料だけが並び、1 件ずつ取り消せる", async () => {
    const onRevoke = vi.fn();
    const grant = (key: string, name: string) => ({ key, name, version: "1", fingerprint: "f", kind: "adapter" as const });
    const documents = { permissions: [permission, { ...permission, id: "p2", app: "k2", docId: "h2" }], titleOf: (d: string) => `資料 ${d}`, onRevoke };
    await show(<GrantRows grants={[grant("k1", "claude-code"), grant("k2", "claude-ai")]} onRevoke={noop} documents={documents} />);
    const [first, second] = [...el.querySelectorAll("li")];
    expect(first.querySelectorAll('[data-testid="document-permission"]')).toHaveLength(1);
    expect(first.textContent).toContain("『資料 h1』");
    expect(second.textContent).toContain("『資料 h2』");
    await click(second.querySelector<HTMLElement>('[data-testid="document-permission"] button'));
    expect(onRevoke.mock.calls).toEqual([["p2"]]);
  });
});

describe("4b. どの AI か（#1011・ADR-0047 D9）", () => {
  it("同じアプリに 2 回渡した資料は番号で見分けられ、2 つの接続が使っている許可には印が付く", async () => {
    const two = [{ ...permission, label: "claude-code #1" }, { ...permission, id: "p2", label: "claude-code #2", twoUsers: true }];
    await show(<GrantRows grants={[{ key: "k1", name: "claude-code", version: "1", fingerprint: "f", kind: "adapter" }]} onRevoke={noop} documents={{ permissions: two, titleOf: () => "報告", onRevoke: noop }} />);
    const [one, other] = [...el.querySelectorAll('[data-testid="document-permission"]')];
    expect(one.textContent).toContain("『報告』 #1");
    expect(one.textContent).not.toContain(ja.collabPanel.twoUsers);
    expect(other.textContent).toContain("『報告』 #2");
    expect(other.querySelector("p")!.textContent).toBe(ja.collabPanel.twoUsers);
  });

  it("変更の一覧は、作業ごとに AI の名前を出す", async () => {
    const change = (changeId: string, by: string) => ({ changeId, batchId: by, by, tool: "set_slide_markdown", kind: "edit" as const, at: "2026-12-26T00:00:00Z", slides: [{ index: 0, title: "t" }], status: "applied" as const, canRevert: true });
    const lists = { changes: [change("1", "claude-code #1"), change("2", "claude-code #2")], memos: [], error: null, refresh: noop, revert: async () => ({ ok: true }), detail: async () => [], addMemo: async () => true, removeMemo: async () => {} };
    await show(<AiChangeList lists={lists} />);
    expect([...el.querySelectorAll('[data-testid="batch-by"]')].map((x) => x.textContent)).toEqual(["claude-code #1", "claude-code #2"]);
  });

  it("裏のタブには、AI が変えた印が出る。前のタブには出ない", async () => {
    const doc = (d: string) => ({ id: d, title: d, hostDocId: `h-${d}`, history: { past: [], present: null, future: [], lastTs: 0 } }) as unknown as DocState;
    const marks = new Map(["a", "b"].map((d) => [`h-${d}`, { users: ["claude-code"], unseen: true }]));
    await show(<DocTabs docs={[doc("a"), doc("b")]} activeId="a" onSwitch={noop} onClose={noop} onNew={noop} marks={marks} />);
    expect(el.querySelectorAll('[role="img"]')).toHaveLength(1);
    expect(el.querySelector('[title^="b"]')!.getAttribute("title")).toBe(`b\n使用できる AI: claude-code\n${ja.docTabs.unseen}`);
  });
});

describe("5. 「AI に共有」で開くアプリ", () => {
  const plan = (app: AiAppPlan["app"], o: Partial<AiAppPlan> = {}): AiAppPlan => ({ app, found: true, registered: "same", restart: false, bundled: false, action: { kind: "file", path: "", entry: {} }, ...o });
  const both = { kind: "resolved" as const, plans: [plan("claudeCode", { bundled: true }), plan("claudeDesktop")] };
  it("許可したアプリの名前 → 分からなければ登録の様子から。Claude 以外はそのアプリ", () => {
    expect(shareApp(both, "claude", ["claude-ai"])).toEqual({ app: "claudeDesktop", bundled: false });
    expect(shareApp(both, "claude", ["claude-code"])).toEqual({ app: "claudeCode", bundled: true });
    expect(shareApp(both, "claude", ["claude-code", "claude-ai"])).toEqual({ app: "claudeCode", bundled: true });
    expect(shareApp(null, "cursor", [])).toEqual({ app: "cursor", bundled: false });
  });
});

it("ja / en の文言がそろっている", () => {
  for (const k of ["shareAi", "docRequest", "collab", "collabPanel", "collabApproval", "aiHub"] as const) expect(Object.keys(en[k]).sort(), k).toEqual(Object.keys(ja[k]).sort());
});
