// @vitest-environment jsdom
/**
 * connect-target-picker-823.test.tsx — #823: 接続先の部品（ConnectTargetPicker）の動き。
 *  1. 押す前に見える操作は「接続先 4 つ＋主ボタン 1 つ」だけ（#952）。塗りのボタンは主ボタン 1 つ。
 *  2. 接続先ごとの主ボタンが、connect-targets.ts の登録内容をそのままコピーする／開く（R8: 文字列を部品で作らない）。
 *  3. 選んだ接続先は記憶され、次に開いたときも同じ。
 *  4. つなぐを押した後は Claude Desktop に切り替えられ、.mcpb の導入（ブラウザ版では理由の文）が主になる。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../src/i18n";
import ja from "../src/i18n/locales/ja.json";
import ConnectTargetPicker from "../src/components/ConnectTargetPicker";
import { copilotCliCommand, copilotConfigJson, cursorInstallLink } from "../src/components/connect-targets";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
const writeText = vi.fn(async (text: string) => { void text; });
beforeEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage("ja");
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  writeText.mockClear();
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
});

async function mount(props: { tried?: boolean; onTried?: () => void } = {}) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(<ConnectTargetPicker {...props} />));
}
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>("[data-testid=connect-targets] button")];
const byText = (s: string) => {
  const b = buttons().find((x) => x.textContent?.replace("✓", "").trim() === s);
  if (!b) throw new Error(`no button ${s}: ${buttons().map((x) => x.textContent).join(" | ")}`);
  return b;
};
const click = (b: HTMLElement) => act(async () => { b.click(); });

const connect = (app: string) => ja.connectTargets.connect.replace("{{app}}", app);

describe("#952 押す前に見える操作は 1 手だけ", () => {
  it("どの接続先でも: 接続先 4 ＋ 主ボタン 1。塗りのボタンは主ボタンだけ", async () => {
    await mount();
    for (const [target, app] of [
      ["Claude", "Claude Code"], ["GitHub Copilot", "GitHub Copilot"], ["VS Code + Copilot", "VS Code + Copilot"], ["Cursor（Grok Build）", "Cursor（Grok Build）"],
    ]) {
      await click(byText(target));
      expect(buttons().length, target).toBe(5);
      expect(buttons()[4].textContent).toBe(connect(app));
      expect(buttons().filter((b) => /(^| )bg-accent( |$)/.test(b.className)).map((b) => b.textContent)).toEqual([connect(app)]);
      expect(buttons().filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent)).toEqual([`${target}✓`]);
    }
  });

  it("つなぐを押したら、押したと知らせる（接続を確認・詳細はその後に出る）", async () => {
    const onTried = vi.fn();
    await mount({ onTried });
    await click(byText("GitHub Copilot"));
    expect(onTried).not.toHaveBeenCalled();
    await click(byText(connect("GitHub Copilot")));
    expect(onTried).toHaveBeenCalledTimes(1);
  });
});

describe("#823 主ボタンは登録内容をそのまま使う", () => {
  it("GitHub Copilot: copilot mcp add のコマンドをコピーし、コピーしたと言う", async () => {
    await mount();
    await click(byText("GitHub Copilot"));
    await click(byText(connect("GitHub Copilot")));
    expect(writeText).toHaveBeenCalledWith(copilotCliCommand(null));
    expect(document.querySelector("[role=status]")?.textContent).toBe(`${ja.connectTargets.copiedNotice} ${ja.connectTargets.copilotNext}`);
  });

  it("VS Code + Copilot: ~/.copilot/mcp-config.json の断片をコピー", async () => {
    await mount();
    await click(byText("VS Code + Copilot"));
    await click(byText(connect("VS Code + Copilot")));
    expect(writeText).toHaveBeenCalledWith(copilotConfigJson(null));
  });

  it("クリップボードが使えなければ、そう言う（黙らない）", async () => {
    writeText.mockRejectedValueOnce(new Error("blocked"));
    await mount();
    await click(byText("GitHub Copilot"));
    await click(byText(connect("GitHub Copilot")));
    expect(document.querySelector("[role=alert]")?.textContent).toBe(ja.collabPanel.copyFailedNotice);
  });

  it("Cursor: install link を開く", async () => {
    const assign = vi.fn();
    const loc = window.location;
    Object.defineProperty(window, "location", { value: { ...loc, assign }, configurable: true });
    try {
      await mount();
      await click(byText("Cursor（Grok Build）"));
      await click(byText(connect("Cursor（Grok Build）")));
      expect(assign).toHaveBeenCalledWith(cursorInstallLink(null));
    } finally {
      Object.defineProperty(window, "location", { value: loc, configurable: true });
    }
  });

  it("押した後は Claude Desktop に切り替えられ、.mcpb の導入が主になる（ブラウザ版は理由の文）", async () => {
    await mount({ tried: true });
    await click(byText(ja.connectTargets.switchClaude.replace("{{app}}", "Claude Desktop")));
    expect(document.body.textContent).toContain(ja.collabPanel.mcpbBrowser);
    expect(document.body.textContent).not.toContain(connect("Claude Code"));
    await click(byText(ja.connectTargets.switchClaude.replace("{{app}}", "Claude Code"))); // …and back
    expect(document.body.textContent).toContain(connect("Claude Code"));
  });
});

describe("#823 選んだ接続先の記憶", () => {
  it("選んだ接続先は次に開いたときも選ばれている", async () => {
    await mount();
    await click(byText("VS Code + Copilot"));
    await act(async () => root!.unmount());
    root = null;
    document.body.innerHTML = "";
    await mount();
    expect(byText("VS Code + Copilot").getAttribute("aria-pressed")).toBe("true");
  });
});
