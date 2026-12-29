// @vitest-environment jsdom
/** doc-tabs.test.tsx — 資料のタブ: 1 つでも出る。「＋」で新しい資料、見える「×」、AI と共有中の印。 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import i18n from "../src/i18n";
import DocTabs from "../src/components/DocTabs";
import { useDeckController } from "../src/components/useDeckController";
import { makeDoc, type DocState } from "../src/components/useDocumentStore";
import { parseMd } from "../src/engine/md-parser";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = (() => Promise.resolve()) as never; // as in newer browsers; an effect that returns it takes the app down
let box: HTMLElement, root: Root;
beforeEach(() => { box = document.createElement("div"); document.body.append(box); root = createRoot(box); });
afterEach(async () => { await act(async () => root.unmount()); box.remove(); await i18n.changeLanguage("ja"); });

const on = { switch: vi.fn(), close: vi.fn(), new: vi.fn() };
const show = (docs: DocState[], activeId: string) =>
  act(async () => root.render(<DocTabs docs={docs} activeId={activeId} onSwitch={on.switch} onClose={on.close} onNew={on.new} />));
const names = () => [...box.querySelectorAll(".truncate")].map((e) => e.textContent!);
const named = (label: string) => box.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const press = (b: HTMLElement | null) => act(async () => b!.click());
const history = (md: string) => ({ past: [], present: parseMd(md), future: [], lastTs: 0 });
const file = makeDoc({ id: "f", title: "提案", history: history("# 提案") });
const blank = makeDoc({ id: "a", title: "無題" });

it("one document has its tab too, with × and ＋; both work without the tab being pressed", async () => {
  await show([file], "f");
  expect(names()).toEqual(["提案"]);
  await press(named("「提案」を閉じる"));
  await press(named("新しい資料"));
  expect([on.close.mock.calls, on.new.mock.calls.length, on.switch.mock.calls]).toEqual([[["f"]], 1, []]);
});

it("the empty document alone has no ×: there is nothing to close. Beside another it has one", async () => {
  await show([blank], "a");
  expect([names(), named("「無題」を閉じる")]).toEqual([["無題"], null]);
  await show([blank, file], "f");
  expect(names()).toEqual(["無題", "提案"]);
  expect(named("「無題」を閉じる")).not.toBeNull();
});

it("a document shared with an AI says so, and its × says why it does not close (a press still reports it)", async () => {
  on.close.mockClear();
  await show([file, { ...file, id: "s", title: "共有", hostDocId: "h" }], "f");
  expect([...box.querySelectorAll("[data-doc-tab]")].map((e) => e.textContent!.includes("共有中"))).toEqual([false, true]);
  const x = named("「共有」を閉じる")!;
  expect([x.getAttribute("aria-disabled"), x.title]).toEqual(["true", "AI と共有中のため閉じられません"]);
  await press(x);
  expect(on.close.mock.calls).toEqual([["s"]]);
  expect(box.querySelector('[aria-current="true"]')!.textContent).toBe("提案");
});

it("an unnamed document follows the language it is shown in, and goes by its first slide's title", async () => {
  await i18n.changeLanguage("en");
  await show([blank, { ...blank, id: "b", history: history("# 四半期報告") }], "a");
  expect(names()).toEqual(["Untitled", "四半期報告"]);
});

it("＋ keeps the template in use; closing the last document leaves an empty one; a notice does not follow to another tab", async () => {
  let c!: ReturnType<typeof useDeckController>;
  const Probe = () => { c = useDeckController(); return null; };
  await act(async () => root.render(<Probe />));
  const templateData = { layouts: [] } as unknown as NonNullable<DocState["templateData"]>;
  await act(async () => void c.openDoc({ deck: parseMd("# A"), templateData, templateName: "わが社の型", title: "A" }));
  expect(c.docs.map((d) => d.title)).toEqual(["A"]); // it took the empty tab the app starts with
  await act(async () => c.setEditNotice("A の知らせ"));
  await act(async () => c.handleNewDoc());
  expect([c.docs.map((d) => d.title), c.deck, c.templateName, c.editNotice]).toEqual([["A", "無題"], null, "わが社の型", null]);
  await act(async () => c.closeDoc(c.activeId));
  await act(async () => c.closeDoc(c.activeId));
  expect([c.docs.map((d) => d.title), c.deck, c.templateName]).toEqual([["無題"], null, "わが社の型"]);
});
