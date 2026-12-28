// @vitest-environment jsdom
/**
 * template-dialog-843.test.tsx — #843: 上部バーの 🎨 を 📁 ファイルのメニューに入れた。
 *  1. 📁 ファイル →「🎨 テンプレート…」に今の名前が出る。押せないときは名前の代わりに理由が出る。
 *  2. ダイアログの項目は、閉じてから 1 回だけ実行する（メニューと同じ）。🗑 は閉じない。押せない項目は何もしない。
 *  3. プレビューの上の名前（TemplateName）は、名前で見つかり、押すと開く。押せない理由は 📁 ファイルの項目と同じ文。
 * 幅と実際の流れは e2e（topbar-width-713・template-augment・ux-budget の「テンプレートを変える」）。
 */
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../src/i18n";
import { FileMenuPanel } from "../src/components/Toolbar";
import TemplateDialog from "../src/components/TemplateDialog";
import TemplateName from "../src/components/TemplateName";
import { DropdownMenu } from "../src/components/ui/dropdown-menu";
import { BarMenuContent } from "../src/components/BarMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const noop = () => {};
const t = (k: string, o?: Record<string, unknown>) => i18n.t(k, o) as string;
const masters = [{ id: "a", name: "技術報告", builtin: true }, { id: "m1", name: "会社", builtin: false }];

beforeAll(async () => { await i18n.changeLanguage("ja"); });
let root: Root | null = null;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
});
async function mount(node: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(node));
}
const press = (el: HTMLElement) => act(async () => { el.click(); });
const button = (part: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => (b.textContent ?? "").includes(part))!;

describe("#843 📁 ファイルの中のテンプレート", () => {
  const file = (gate?: "shared" | "busy", onOpen = noop) => (
    <DropdownMenu open>
      <BarMenuContent>
        <FileMenuPanel onSave={noop} onGenerate={noop} generating={false} hasSpec={false} htmlTransition="slide" onHtmlTransition={noop}
          template={{ name: "会社", onOpen, gate }} />
      </BarMenuContent>
    </DropdownMenu>
  );
  const item = () => document.querySelector<HTMLElement>("[data-testid=file-template]")!;

  it("今の名前が出て、スライドが無くても押せる", async () => {
    const onOpen = vi.fn();
    await mount(file(undefined, onOpen));
    expect(item().textContent).toBe(`${t("menu.opensDialog", { title: t("toolbar.template") })}会社`);
    await press(item());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it.each([["shared", "masterPicker.gateShared"], ["busy", "masterPicker.gateBusy"]] as const)("%s: 押せず、理由が見える", async (gate, key) => {
    const onOpen = vi.fn();
    await mount(file(gate, onOpen));
    expect(t(key)).not.toBe(key);
    expect(item().getAttribute("aria-disabled")).toBe("true");
    expect(item().textContent).toContain(t(key));
    await press(item());
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe("#843 テンプレートのダイアログ", () => {
  it("項目は閉じてから 1 回だけ実行する", async () => {
    const calls: string[] = [];
    await mount(<TemplateDialog open onClose={() => calls.push("close")} masters={masters} activeId="a" template={null} onAugment={noop}
      onSelect={(id) => calls.push(`select:${id}`)} onImport={() => calls.push("import")} />);
    await press(button("会社"));
    await press(button(t("masterPicker.importLabel")));
    expect(calls).toEqual(["close", "select:m1", "close", "import"]);
  });

  it("🗑 は閉じない。押せない「強化」は閉じも実行もしない", async () => {
    const onClose = vi.fn();
    const onRemove = vi.fn();
    const onAugment = vi.fn();
    await mount(<TemplateDialog open onClose={onClose} masters={masters} activeId="a" template={null} onAugment={onAugment} onSelect={noop} onRemove={onRemove} />);
    await press(button("🗑"));
    expect(onRemove).toHaveBeenCalledWith("m1");
    const augment = document.querySelector<HTMLElement>("[data-testid=master-augment]")!;
    expect(augment.getAttribute("aria-disabled")).toBe("true");
    await press(augment);
    expect(onAugment).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("#843 プレビューの上のテンプレート名", () => {
  const name = () => document.querySelector<HTMLButtonElement>("button")!;
  const tip = () => document.getElementById(name().getAttribute("aria-describedby")!)!.textContent;

  it("読み上げの名前は「テンプレート：<名前>」で、押すと開く", async () => {
    const onOpen = vi.fn();
    await mount(<TemplateName name="会社" onOpen={onOpen} />);
    expect(name().getAttribute("aria-label")).toBe("テンプレート：会社");
    expect(tip()).toBe(t("masterPicker.buttonTitle"));
    await press(name());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("変えられないときは押せず、理由は 📁 ファイルの項目と同じ文", async () => {
    await mount(<TemplateName name="会社" gate="shared" onOpen={noop} />);
    expect(name().disabled).toBe(true);
    expect(tip()).toBe(t("masterPicker.gateShared"));
  });
});
