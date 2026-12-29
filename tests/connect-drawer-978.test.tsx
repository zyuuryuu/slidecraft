// @vitest-environment jsdom
/**
 * connect-drawer-978.test.tsx — #978／#979: ✨ AI を開いてから AI アプリとつながるまでの画面（AiHub ＋ ConnectDrawer）。
 *  1. 開くとつなぐ窓が出て、何をどこに書くかを見せる。つなぐを押すまで何も登録しない。
 *  2. 登録できたら話しかけ方に進む。つながったら窓は閉じ、名前つきで 1 回だけ知らせる。
 *  3. 失敗したら窓は開いたまま、理由と、コピーした登録内容の貼り先を出す。
 *  4. 読めない設定ファイル・見つからないアプリには書かず、手で貼る内容をコピーする。
 *  5. Esc で閉じる。承認ダイアログが出ている間は Esc で閉じない（手前のダイアログの操作を奪わない）。
 *  6. 「AI アプリなしで使用」は下のパネル。ブラウザ版でも、ホストが止まっていても、つなぐ窓は使える。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../src/i18n";
import ja from "../src/i18n/locales/ja.json";
import AiHub from "../src/components/AiHub";
import { copilotConfigJson, cursorInstallLink } from "../src/components/connect-targets";
import type { AiApp, AiAppPlan, AiAppsLookup, RegisterResult } from "../src/ipc/ai-apps";
import type { AiHostLists } from "../src/components/useAiHostLists";
import type { useCollab } from "../src/components/useCollab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  lookup: { kind: "browser" } as unknown,
  register: vi.fn(async (app: string): Promise<unknown> => { void app; return { kind: "written", path: "/x", backup: null }; }),
}));
vi.mock("../src/ipc/ai-apps", async (orig) => ({ ...(await orig<object>()), lookupAiApps: async () => h.lookup, registerAiApp: h.register }));

const file = (path: string): AiAppPlan["action"] => ({ kind: "file", path, entry: {} });
const plan = (app: AiApp, over: Partial<AiAppPlan> = {}): AiAppPlan => ({ app, found: true, registered: "no", restart: false, bundled: false, action: file(`/Users/a/${app}.json`), ...over });
const claude = plan("claudeCode", { action: { kind: "command", program: "/bin/claude", steps: [["mcp", "add", "slidecraft", "--", "slidecraft-mcp"]], writes: "/Users/a/.claude.json" } });
const missing = (app: AiApp) => plan(app, { found: false, action: { kind: "manual", reason: "notFound", path: `/Users/a/${app}.json`, detail: "" } });
const resolve = (...plans: AiAppPlan[]): AiAppsLookup => ({ kind: "resolved", plans });

let root: Root | null = null;
const writeText = vi.fn(async (s: string) => { void s; });
const onClose = vi.fn();
const onConnected = vi.fn();
const noop = () => {};
const lists = { changes: [], memos: [], error: null } as unknown as AiHostLists;
const selected = new Set([0]);
const collabOf = (over: object = {}) =>
  ({ available: true, status: "connected", aiActive: false, grants: [], grantsRead: true, start: noop, stop: noop, revoke: noop, ...over }) as unknown as ReturnType<typeof useCollab>;
const allowed = { aiActive: true, grants: [{ key: "k", name: "Claude Code", version: "1", fingerprint: "f", kind: "adapter" }] };

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function show(collab = collabOf(), over: { pendingApprovals?: number; open?: boolean } = {}) {
  if (!root) root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root!.render(
    <AiHub sharing={{ activeId: "t", canShare: true, share: async () => undefined, titleOf: () => "" }} open={over.open ?? true} onClose={onClose} onConnected={onConnected} collab={collab} follow={{ enabled: true, setEnabled: noop }}
      pendingApprovals={over.pendingApprovals ?? 0} hostDocId={undefined} hasDeck activeSlide={0} selected={selected} lists={lists} onJump={noop}
      inApp={<div data-testid="in-app" />}>
      <input data-testid="editor" />
    </AiHub>,
  ));
  await flush();
}
const drawer = () => document.querySelector<HTMLElement>("[data-testid=connect-drawer]");
const text = () => drawer()?.textContent ?? "";
const main = () => document.querySelector<HTMLButtonElement>("[data-testid=connect-main]")!;
const button = (label: string) => {
  const b = [...drawer()!.querySelectorAll("button")].find((x) => x.textContent!.startsWith(label));
  if (!b) throw new Error(`no button ${label}: ${text()}`);
  return b;
};
const press = async (b: HTMLElement) => { await act(async () => b.click()); await flush(); };
const esc = async () => {
  await act(async () => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
  await flush();
};
const fill = (s: string, v: Record<string, string>) => s.replace(/\{\{(\w+)\}\}/g, (_, k: string) => v[k]);

beforeEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage("ja");
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  h.lookup = resolve(claude, missing("claudeDesktop"), missing("copilot"), plan("vscode"), plan("cursor"));
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

describe("つなぐ前", () => {
  it("接続先 4 つと、何をどこに書くかを見せる。つなぐを押すまで登録しない", async () => {
    await show();
    expect([...drawer()!.querySelectorAll("[data-testid=connect-targets] [aria-pressed]")].map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false", "false", "false"]);
    expect(text()).toContain("/bin/claude mcp add slidecraft -- slidecraft-mcp");
    expect(text()).toContain("~/.claude.json");
    expect(main().textContent).toBe("Claude Code の設定に追加");
    await press(button("VS Code + Copilot"));
    expect(text()).toContain("~/vscode.json");
    expect(text()).toContain(ja.connectTargets.whereFile);
    expect(h.register).not.toHaveBeenCalled();
    expect(document.querySelector("[data-testid=ai-hub]")).toBeNull();
  });

  it("つなぐは選んだアプリの名前だけを渡し、登録できたら話しかけ方と接続待ちを出す", async () => {
    await show();
    await press(button("VS Code + Copilot"));
    await press(main());
    expect(h.register.mock.calls).toEqual([["vscode"]]);
    expect(text()).toContain(fill(ja.connectTargets.how.registered, { app: "VS Code + Copilot" }));
    expect(text()).toContain(ja.aiHub.ask.reviewDeck);
    expect(text()).toContain(fill(ja.connectTargets.waiting, { app: "VS Code + Copilot" }));
    expect(writeText).not.toHaveBeenCalled();
  });

  it("登録済みのアプリなら、登録を飛ばして話しかけ方から始まる", async () => {
    h.lookup = resolve({ ...claude, registered: "same" });
    await show();
    expect(text()).toContain(fill(ja.connectTargets.how.already, { app: "Claude Code" }));
    expect(h.register).not.toHaveBeenCalled();
  });
});

describe("Claude Code と Claude Desktop の違い（#1005）", () => {
  it("デスクトップアプリだけの PC: Desktop を選んで出し、どちらがどこで使えるかを並べて見せ、切り替えられる", async () => {
    h.lookup = resolve({ ...claude, bundled: true }, plan("claudeDesktop", { restart: true }));
    await show();
    expect(main().textContent).toBe("Claude Desktop の設定に追加");
    expect(text()).toContain(ja.connectTargets.usable.claudeDesktop);
    expect(text()).toContain(ja.connectTargets.usable.claudeCode);
    await press(button(fill(ja.connectTargets.switchClaude, { app: "Claude Code" })));
    expect(main().textContent).toBe("Claude Code の設定に追加");
    h.register.mockResolvedValueOnce({ kind: "ran", program: "/bin/claude", args: [], exitCode: 1, stdout: "", stderr: "no", timedOut: false } satisfies RegisterResult);
    await press(main());
    expect(writeText).toHaveBeenCalledWith("/bin/claude mcp add slidecraft -- slidecraft-mcp");
    expect(text()).toContain(ja.connectTargets.manual.claudeCodeBundled);
  });

  it("登録済みの画面でも、使える場所を示す。Claude 以外には出さない", async () => {
    h.lookup = resolve({ ...claude, registered: "same" }, plan("claudeDesktop"));
    await show();
    expect(text()).toContain(ja.connectTargets.usable.claudeCode);
    h.lookup = resolve(plan("cursor"));
    await act(async () => root!.unmount());
    root = null;
    await show();
    expect(text()).not.toContain(ja.connectTargets.row.usable);
  });
});

describe("3 つの手順（#988）", () => {
  const current = () => document.querySelector("[data-testid=connect-steps] [aria-current=step]")?.textContent ?? "";
  const filled = () => [...drawer()!.querySelectorAll("button")].filter((b) => /(^| )bg-accent( |$)/.test(b.className)).map((b) => b.textContent);

  it("登録前 → 登録の直後 → 許可待ちで、今の段が進む。登録の直後は、再起動と話しかけ方と許可の予告が読める", async () => {
    h.lookup = resolve(missing("claudeCode"), plan("claudeDesktop", { restart: true }));
    await show();
    expect(current()).toContain(ja.connectTargets.steps.register);
    await press(main());
    expect(current()).toContain(ja.connectTargets.steps.ask);
    expect(text()).toContain(fill(ja.connectTargets.nextRestart, { app: "Claude Desktop" }));
    expect(text()).toContain(ja.connectTargets.restartNote);
    expect(text()).toContain(ja.connectTargets.approveLater);
    expect(text()).toContain(fill(ja.connectTargets.askAgain, { app: "Claude Desktop" }));
    await show(collabOf(), { pendingApprovals: 1 });
    expect(current()).toContain(ja.connectTargets.steps.approve);
    expect(text()).toContain(ja.connectTargets.approveNow);
  });

  it("コピーしただけなら、まだ登録の段", async () => {
    await show();
    await press(button("GitHub Copilot"));
    await press(main());
    expect(current()).toContain(ja.connectTargets.steps.register);
    expect(filled()).toEqual([ja.connectTargets.copyAsk]);
  });

  it("Claude は文を入れて開ける。塗りのボタンは 1 つ。開けなければそう言う", async () => {
    h.lookup = resolve({ ...claude, registered: "same" });
    await show();
    const open = fill(ja.connectTargets.openWithAsk, { app: "Claude Code" });
    expect(filled()).toEqual([open]);
    const loc = window.location;
    const assign = vi.fn();
    Object.defineProperty(window, "location", { value: { ...loc, assign }, configurable: true });
    try {
      await press(button(open));
      expect(assign).toHaveBeenCalledWith(`claude-cli://open?q=${encodeURIComponent(ja.aiHub.ask.reviewDeck)}`);
      assign.mockImplementationOnce(() => { throw new Error("no handler"); });
      await press(button(open));
      expect(text()).toContain(fill(ja.connectTargets.openFailed, { app: "Claude Code" }));
    } finally {
      Object.defineProperty(window, "location", { value: loc, configurable: true });
    }
  });
});

describe("許可の取り消し（#988）", () => {
  it("つないだ後の「…」→「許可したアプリ」で、すぐ取り消せる", async () => {
    const revoke = vi.fn(async () => {});
    await show(collabOf({ ...allowed, revoke }));
    const press2 = async (e: HTMLElement) => { await act(async () => { e.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })); e.click(); }); await flush(); };
    await press2(document.querySelector<HTMLElement>("[data-testid=collab-more]")!);
    const item = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((x) => x.textContent === ja.collabPanel.grantsMenu)!;
    await press2(item);
    const list = document.querySelector<HTMLElement>("[data-testid=collab-grants]")!;
    expect(list.textContent).toContain("Claude Code");
    await press([...list.querySelectorAll("button")].find((b) => b.textContent === ja.collabPanel.revoke)!);
    expect(revoke).toHaveBeenCalledWith("k");
  });
});

describe("つながった瞬間", () => {
  it("名前つきで 1 回だけ知らせ、窓は消える（開いたままでも右の列になる）", async () => {
    await show();
    await show(collabOf(allowed));
    expect(onConnected.mock.calls).toEqual([["Claude Code", true]]);
    expect(drawer()).toBeNull();
    await show(collabOf(allowed));
    expect(onConnected).toHaveBeenCalledTimes(1);
  });

  it("許可済みのアプリが、閉じている間に動き始めても知らせない（毎回は言わない）", async () => {
    await show(collabOf({ grants: allowed.grants }), { open: false });
    await show(collabOf(allowed), { open: false });
    expect(onConnected).not.toHaveBeenCalled();
  });

  it("形が変わっても編集画面は作り直さない（入力中の文字が残る）", async () => {
    await show();
    const editor = document.querySelector<HTMLInputElement>("[data-testid=editor]")!;
    editor.value = "途中";
    await show(collabOf(allowed));
    expect(document.querySelector("[data-testid=editor]")).toBe(editor);
  });
});

describe("登録できないとき", () => {
  it("失敗: 窓は開いたまま、理由・出力・コピーした登録内容の貼り先を出す", async () => {
    h.register.mockResolvedValueOnce({ kind: "ran", program: "/bin/claude", args: [], exitCode: 1, stdout: "", stderr: "permission denied", timedOut: false } satisfies RegisterResult);
    await show();
    await press(main());
    expect(text()).toContain(fill(ja.connectTargets.failure.ranFailed, { code: "1" }));
    expect(text()).toContain("permission denied");
    expect(text()).toContain(ja.connectTargets.copiedNotice);
    expect(text()).toContain(ja.connectTargets.manual.claudeCode);
    expect(writeText).toHaveBeenCalledWith("claude mcp add slidecraft -- slidecraft-mcp");
    expect(main()).not.toBeNull(); // もう一度押せる
    expect(document.querySelector("[data-testid=connect-help]")).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("読めない設定ファイルには書かない: 理由を出し、主ボタンはコピーになる", async () => {
    h.lookup = resolve(missing("claudeCode"), plan("vscode", { action: { kind: "manual", reason: "unreadable", path: "/Users/a/.copilot/mcp-config.json", detail: "line 3" } }));
    await show();
    expect(text()).toContain(fill(ja.connectTargets.failure.unreadable, { path: "~/.copilot/mcp-config.json", error: "line 3" }));
    expect(main().textContent).toBe(ja.connectTargets.copyManual);
    await press(main());
    expect(h.register).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledWith(copilotConfigJson(null));
    expect(text()).toContain(ja.connectTargets.manual.vscode);
  });

  it("クリップボードも使えなければ、そう言う（先に進まない）", async () => {
    writeText.mockRejectedValueOnce(new Error("blocked"));
    await show();
    await press(button("GitHub Copilot"));
    await press(main());
    expect(text()).toContain(ja.collabPanel.copyFailedNotice);
    expect(main()).not.toBeNull();
  });

  it("Cursor が見つからないときは install link を開く", async () => {
    h.lookup = resolve(claude, missing("cursor"));
    const assign = vi.fn();
    const loc = window.location;
    Object.defineProperty(window, "location", { value: { ...loc, assign }, configurable: true });
    try {
      await show();
      await press(button("Cursor（Grok Build）"));
      await press(main());
      expect(assign).toHaveBeenCalledWith(cursorInstallLink(null));
    } finally {
      Object.defineProperty(window, "location", { value: loc, configurable: true });
    }
  });
});

describe("閉じ方と、ほかの入口", () => {
  it("Esc で閉じる。承認ダイアログが出ている間は閉じない", async () => {
    await show();
    await show(collabOf(), { pendingApprovals: 1 });
    await esc();
    expect(onClose).not.toHaveBeenCalled();
    await show(collabOf(), { pendingApprovals: 0 });
    await esc();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("選んだ接続先を覚え、つなぐを押した後は「接続できない場合」が出る（起動し直しても）", async () => {
    await show();
    expect(document.querySelector("[data-testid=connect-help]")).toBeNull();
    await press(button("Cursor（Grok Build）"));
    await press(main());
    await act(async () => root!.unmount());
    root = null;
    await show();
    expect(main().textContent).toBe("Cursor（Grok Build） の設定に追加");
    expect(document.querySelector("[data-testid=connect-help]")).not.toBeNull();
  });

  it("「AI アプリなしで使用」は下のパネルで開き、戻ると窓に戻る", async () => {
    await show();
    await press(button(ja.aiHub.noAppTitle));
    expect(drawer()).toBeNull();
    expect(document.querySelector("[data-testid=in-app]")).not.toBeNull();
    await press(document.querySelector<HTMLElement>("[data-testid=ai-noapp-toggle]")!);
    expect(drawer()).not.toBeNull();
  });

  it("ブラウザ版: 調べられないが、登録内容はコピーできる", async () => {
    localStorage.setItem("slidecraft_ai_noapp_open", "0");
    h.lookup = { kind: "browser" };
    await show(collabOf({ available: false, status: "idle", grants: undefined, grantsRead: false }));
    expect(text()).toContain(ja.aiHub.lead.unavailable);
    expect(main().textContent).toBe(ja.connectTargets.copyManual);
  });

  it("ホストが止まっていても窓は使え、再開できる", async () => {
    const start = vi.fn();
    await show(collabOf({ status: "error", error: "port in use", start }));
    expect(text()).toContain("port in use");
    await press(button(ja.collabPanel.startButton));
    expect(start).toHaveBeenCalled();
    expect(main().textContent).toBe("Claude Code の設定に追加");
  });
});
