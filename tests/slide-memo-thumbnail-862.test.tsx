// @vitest-environment jsdom
/** #862: スライド一覧のサムネイルから AI への依頼メモを付ける操作（SlideList）。ホストとの往復は ai-hub-live-d2.test.tsx。 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../src/i18n";
import SlideList from "../src/components/SlideList";
import { parseMd } from "../src/engine/md-parser";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeAll(() => i18n.changeLanguage("ja"));

const A = "# 表紙", B = "# 現状\n\n- a", C = "# 課題\n\n- b";
const deckOf = (...s: string[]) => parseMd(s.join("\n\n---\n\n"));
const base = deckOf(A, B, C);
const onSelect = vi.fn();
const onAddMemo = vi.fn<(index: number, text: string) => Promise<boolean>>();
let el: HTMLDivElement;
let root: Root;
beforeEach(() => {
  onSelect.mockReset();
  onAddMemo.mockReset().mockResolvedValue(true);
  el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
});
afterEach(async () => {
  await act(async () => root.unmount());
  el.remove();
});

const render = (deck = base, memoDocId: string | undefined = "doc1") =>
  act(async () => root.render(<SlideList deck={deck} template={null} activeIndex={0} onSelect={onSelect} onDelete={() => {}} disabled memoDocId={memoDocId} onAddMemo={onAddMemo} />));
const writeButtons = () => [...el.querySelectorAll<HTMLButtonElement>('[data-testid="slide-memo-write"]')];
const composer = () => el.querySelector<HTMLElement>('[data-testid="slide-memo-composer"]');
const area = () => composer()!.querySelector("textarea")!;
const button = (label: string) => [...composer()!.querySelectorAll("button")].find((b) => b.textContent === label)!;
/** 入力欄のすぐ上のサムネイルの index。 */
const under = () => (composer()!.previousElementSibling as HTMLElement | null)?.dataset.slideIdx;
const click = (b: HTMLElement) => act(async () => b.click());
const type = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area(), text);
    area().dispatchEvent(new Event("input", { bubbles: true }));
  });
const key = (init: KeyboardEventInit) => act(async () => void area().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));

describe("#862 サムネイルから依頼メモを付ける", () => {
  it("AI に見えていない資料では 💬 を出さない", async () => {
    await act(async () => root.render(<SlideList deck={base} template={null} activeIndex={0} onSelect={onSelect} onAddMemo={onAddMemo} />));
    expect(writeButtons()).toHaveLength(0);
  });

  it("編集がロック中でも付けられ、選択は変えない → Enter でそのスライドに付いて閉じる", async () => {
    await render();
    expect(writeButtons()).toHaveLength(3);
    expect(el.querySelector('[title="このスライドを削除"]')).toBeNull(); // the lock still hides the edits
    await click(writeButtons()[1]);
    expect(under()).toBe("1");
    expect(document.activeElement).toBe(area());
    expect(button("メモを付ける").disabled).toBe(true);
    await type("ここを図にしたい");
    await key({ key: "Enter", shiftKey: true });
    await key({ key: "Enter", isComposing: true });
    await key({ key: "Enter", keyCode: 229 }); // macOS（WebKit）: 変換を確定する Enter は isComposing が false で届く
    expect(onAddMemo).not.toHaveBeenCalled();
    await key({ key: "Enter" });
    expect(onAddMemo.mock.calls).toEqual([[1, "ここを図にしたい"]]);
    expect(composer()).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("Esc で閉じ、次に開くと空", async () => {
    await render();
    await click(writeButtons()[0]);
    await type("x");
    await key({ key: "Escape" });
    expect(composer()).toBeNull();
    await click(writeButtons()[0]);
    expect(area().value).toBe("");
  });

  it("失敗したら文を残して知らせる", async () => {
    onAddMemo.mockResolvedValue(false);
    await render();
    await click(writeButtons()[2]);
    await type("数字を大きく");
    await click(button("メモを付ける"));
    expect(area().value).toBe("数字を大きく");
    expect(composer()!.querySelector('[role="alert"]')?.textContent).toContain("付けられませんでした");
  });

  it("書いている間に AI が前へ挿入しても、書き始めたスライドに付く", async () => {
    await render();
    await click(writeButtons()[1]);
    await type("表にしたい");
    const field = area();
    const elsewhere = document.body.appendChild(document.createElement("input"));
    elsewhere.focus();
    await render(deckOf(A, "# 新", B, C));
    expect(under()).toBe("2");
    expect(area()).toBe(field); // the same field moved (no remount)…
    expect(document.activeElement).toBe(elsewhere); // …so it doesn't steal the focus
    elsewhere.remove();
    expect(area().value).toBe("表にしたい");
    await key({ key: "Enter" });
    expect(onAddMemo.mock.calls).toEqual([[2, "表にしたい"]]);
  });

  it("書いている間に元のスライドが消えたら付けない・文は残り、別の 💬 で引き継ぐ", async () => {
    await render();
    await click(writeButtons()[1]);
    await type("表にしたい");
    const field = area();
    await render(deckOf(A, C));
    expect(area()).toBe(field);
    expect(composer()!.textContent).toContain("「現状」");
    await key({ key: "Enter" });
    expect(onAddMemo).not.toHaveBeenCalled();
    await click(writeButtons()[1]);
    expect(area().value).toBe("表にしたい");
    await key({ key: "Enter" });
    expect(onAddMemo.mock.calls).toEqual([[1, "表にしたい"]]);
  });

  it("別の資料のタブでは見せず、戻れば書きかけが残る", async () => {
    await render();
    await click(writeButtons()[1]);
    await type("途中");
    await render(deckOf("# 別"), "doc2");
    expect(composer()).toBeNull();
    await render();
    expect(under()).toBe("1");
    expect(area().value).toBe("途中");
  });
});
