// @vitest-environment jsdom
/** browser-guard.test.ts — 再読み込み・印刷・右クリックの「更新」で、開いている資料が消えない。 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { guardBrowserCommands } from "../src/components/browser-guard";

let undo: () => void;
beforeEach(() => { document.body.innerHTML = '<div id="page">x</div><input id="field"><div contenteditable="true"><p id="ed">y</p></div>'; undo = guardBrowserCommands(); });
afterEach(() => undo());
const stopped = (e: Event, on = "page") => { document.getElementById(on)!.dispatchEvent(e); return e.defaultPrevented; };
const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
const menu = () => new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

describe("browser commands in the desktop window", () => {
  it("stops reload and print, wherever the focus is", () => {
    for (const on of ["page", "field", "ed"])
      for (const k of [{ key: "F5" }, { key: "F5", ctrlKey: true }, { key: "r", ctrlKey: true }, { key: "R", ctrlKey: true, shiftKey: true }, { key: "r", metaKey: true }, { key: "p", ctrlKey: true }])
        expect(stopped(key(k), on), JSON.stringify(k)).toBe(true);
  });
  it("leaves typing and the other shortcuts alone", () => {
    for (const k of [{ key: "r" }, { key: "p" }, { key: "c", ctrlKey: true }, { key: "v", ctrlKey: true }, { key: "z", ctrlKey: true }, { key: "F2" }, { key: "r", ctrlKey: true, altKey: true }])
      expect(stopped(key(k), "field"), JSON.stringify(k)).toBe(false);
  });
  it("keeps the right-click menu only where text can be pasted or copied", () => {
    expect(stopped(menu())).toBe(true);
    expect(stopped(menu(), "field")).toBe(false);
    expect(stopped(menu(), "ed")).toBe(false);
    window.getSelection()!.selectAllChildren(document.getElementById("page")!);
    expect(stopped(menu())).toBe(false);
  });
  it("is on in the shipped desktop app", () => {
    expect(readFileSync(resolve(__dirname, "../src/main.tsx"), "utf8")).toMatch(/runningInTauri\(\) && !import\.meta\.env\.DEV\) guardBrowserCommands\(\)/);
  });
});
