// @vitest-environment jsdom
/**
 * toolbar-collab-narrow-750.test.tsx — #750（A 案）: 協働中の ✨ は狭い窓で「✨ AI ●」に縮むが、名前（aria-label）と
 * 説明（BarTip）には「協働編集中」が残る。見た目の切り替え（幅）は jsdom で測れないので e2e
 * （tests/e2e/topbar-collab-750.spec.ts）に置き、ここは名前・説明・読み上げに混ざらないことを固定する。
 */
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../src/i18n";
import Toolbar from "../src/components/Toolbar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const noop = () => {};
const t = (k: string, o?: Record<string, unknown>) => i18n.t(k, o) as string;

let root: Root | null = null;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
});

const bar = (aiCollabActive: boolean): ReactElement => (
  <Toolbar
    onSave={noop} onGenerate={noop} onExportHtml={noop} onSaveProject={noop} onOpenProject={noop} onAiAssist={noop}
    generating={false} hasSpec onHelp={noop} onAiSettings={noop} aiCollabActive={aiCollabActive}
    master={<span>🎨</span>}
  />
);
async function mount(node: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(node));
}
/** ✨ のボタン（top-bar の中で ✨ で始まるもの）。 */
const aiButton = () =>
  [...document.querySelectorAll<HTMLButtonElement>("[data-testid=top-bar] button")].find((b) => (b.textContent ?? "").trim().startsWith("✨"))!;
const describedText = (b: Element) => document.getElementById(b.getAttribute("aria-describedby") ?? "")?.textContent ?? null;

describe.each(["ja", "en"])("#750 協働中の ✨（%s）", (lang) => {
  beforeAll(async () => {
    await i18n.changeLanguage(lang);
  });

  it("協働中: 名前は「✨ AI・協働編集中」（窓の幅によらない）・説明は協働中の説明", async () => {
    await mount(bar(true));
    const b = aiButton();
    expect(b.getAttribute("aria-label")).toBe(t("toolbar.aiCollabLabel"));
    expect(describedText(b)).toBe(t("toolbar.aiCollabTitle"));
  });

  it("協働中: 長い文字と短い文字を両方描き、短い方は読み上げから外す（CSS が幅で片方だけ見せる）", async () => {
    await mount(bar(true));
    const spans = [...aiButton().querySelectorAll("span")];
    const long = spans.find((s) => s.textContent === t("toolbar.aiCollabLabel"));
    const short = spans.find((s) => s.textContent === t("toolbar.aiLabel"));
    expect(long).toBeDefined();
    expect(long!.getAttribute("aria-hidden")).toBeNull();
    expect(short).toBeDefined();
    expect(short!.getAttribute("aria-hidden")).toBe("true");
  });

  it("協働中でない: aria-label を付けない（名前は見えている文字「✨ AI」）・短縮用の span も無い", async () => {
    await mount(bar(false));
    const b = aiButton();
    expect(b.getAttribute("aria-label")).toBeNull();
    expect(b.textContent).toBe(t("toolbar.aiLabel"));
  });
});
