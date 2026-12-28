// @vitest-environment jsdom
/**
 * save-file.test.tsx — ファイルの保存と読み込み（デスクトップ）。
 *  1. 一度保存した（開いた）プロジェクトは、次からは聞かずに同じファイルへ書く。「名前を付けて保存」は聞く。
 *  2. 書き込みに失敗したら必ず知らせ、保存済みにはしない。
 *  3. 書き出しは元のファイルと同じ場所・同じ名前を勧め、中の題名にフォルダの場所を入れない。
 *  4. 同じファイルをもう一度開いたら、開いているタブへ移る。外で書き換わっていたら新しいタブで開く。
 *  5. Ctrl+S / Ctrl+Shift+S / Ctrl+O。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import "../src/i18n";
import ja from "../src/i18n/locales/ja.json";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { bundleProject } from "../src/engine/project-io";
import { parseMd } from "../src/engine/md-parser";

const pc = vi.hoisted(() => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}; // commands.ts looks at it when it loads
  return { files: new Map<string, Uint8Array>(), asked: [] as string[], answer: null as string | null, broken: null as string | null };
});
vi.mock("@tauri-apps/plugin-dialog", () => ({
  save: async (o: { defaultPath: string }) => { pc.asked.push(o.defaultPath); return pc.answer; },
  open: async () => pc.answer,
}));
vi.mock("@tauri-apps/plugin-fs", () => ({
  writeFile: async (p: string, b: Uint8Array) => { if (pc.broken) throw pc.broken; pc.files.set(p, b); }, // a Rust error arrives as a bare string
  readFile: async (p: string) => { if (pc.broken) throw pc.broken; return pc.files.get(p)!; },
  readTextFile: async (p: string) => { if (pc.broken) throw pc.broken; return new TextDecoder().decode(pc.files.get(p)); },
}));

import { useDeckController } from "../src/components/useDeckController";
import { useFileKeys, type FileKeys } from "../src/components/useFileKeys";
import { isUnsaved } from "../src/components/unsaved";
import StartScreen from "../src/components/StartScreen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const FILE = "C:\\Users\\taro\\資料\\提案.scft";
const MD = "# 計画\n\n- 一つ目\n\n---\n\n# 予算\n\n- 二つ目\n";
let template: TemplateData;
let root: Root;
let box: HTMLElement;
let c: ReturnType<typeof useDeckController>;
function Probe() { const now = useDeckController(); useEffect(() => { c = now; }); return null; }
const put = async (md = MD, savedAt = "2026-12-28T00:00:00.000Z") => pc.files.set(FILE, await bundleProject(parseMd(md), template, { templateName: "t", savedAt }));
const active = () => c.docs.find((d) => d.id === c.activeId)!;

beforeAll(async () => { template = await loadTemplate(new Uint8Array(readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")))); });
beforeEach(async () => {
  pc.files.clear(); pc.asked.length = 0; pc.answer = null; pc.broken = null;
  box = document.body.appendChild(document.createElement("div")); root = createRoot(box);
  await act(async () => root.render(<Probe />));
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.useRealTimers(); });
const open = async () => { await put(); await act(() => c.handleOpenProjectFile(FILE)); };

describe("1. 同じファイルへ保存する", () => {
  it("開いたファイルには聞かずに書き、保存済みになる", async () => {
    await open();
    await act(async () => c.setDeck(parseMd(MD.replace("二つ目", "三つ目")), "commit"));
    expect(isUnsaved(active())).toBe(true);
    let name: string | undefined;
    await act(async () => { name = await c.handleSaveProject(); });
    expect(name).toBe("提案.scft");
    expect(pc.asked).toEqual([]);
    expect(isUnsaved(active())).toBe(false);
  });
  it("名前を付けて保存は聞き、次からはその新しいファイルへ聞かずに書く", async () => {
    await open();
    pc.answer = "C:\\別\\新しい名前.scft";
    await act(async () => { await c.handleSaveProjectAs!(); });
    expect(pc.asked).toEqual([FILE]);
    expect([active().filePath, active().title]).toEqual([pc.answer, "新しい名前"]);
    await act(async () => { await c.handleSaveProject(); });
    expect(pc.asked).toHaveLength(1);
  });
  it("保存の窓でやめたら何も変わらない", async () => {
    await open();
    let name: string | undefined = "x";
    await act(async () => { name = await c.handleSaveProjectAs!(); });
    expect(name).toBeUndefined();
    expect(active().filePath).toBe(FILE);
  });
});

describe("2. 失敗は必ず知らせる", () => {
  const editAndBreak = async () => { await open(); await act(async () => c.setDeck(parseMd("# 別\n\n- x\n"), "commit")); pc.broken = "os error 32"; };
  it.each([
    ["プロジェクト", () => c.handleSaveProject(), ja.deckIo.saveFailed],
    ["Markdown", () => c.handleSave(), ja.deckIo.saveFailed],
    ["HTML", () => c.handleExportHtml(), ja.deckIo.htmlFailed],
  ])("%s", async (_n, run, message) => {
    await editAndBreak();
    pc.answer = "C:\\x\\a.x";
    await act(async () => { await run(); });
    expect(c.editNotice).toBe(message.replace("{{error}}", "os error 32"));
    expect(c.parseError).toBeNull(); // the preview stays on screen
    expect(isUnsaved(active())).toBe(true);
  });
  it("開けないファイル: 始め方の画面でも理由が見える", async () => {
    pc.files.set(FILE, new Uint8Array([1, 2, 3]));
    await act(() => c.handleOpenProjectFile(FILE));
    expect(c.editNotice).toContain("プロジェクトを開けません");
    const noop = () => {};
    await act(async () => root.render(<StartScreen notice={c.editNotice} onWithAi={noop} onPaste={noop} onOpenFile={noop} onSample={noop} onDocs={noop} />));
    expect(box.querySelector("[role=alert]")?.textContent).toBe(c.editNotice);
  });
  it("読めない原稿も理由を出す", async () => {
    pc.answer = "C:\\x\\a.md"; pc.broken = "os error 5";
    await act(() => c.handleOpen());
    expect(c.parseError).toContain("os error 5");
  });
});

describe("3. 書き出しの名前と題名", () => {
  it("HTML は同じ場所・同じ名前を勧め、題名にフォルダを入れない", async () => {
    await open();
    pc.answer = "C:\\out.html";
    await act(async () => { await c.handleExportHtml(); });
    expect(pc.asked).toEqual(["C:\\Users\\taro\\資料\\提案.html"]);
    const html = new TextDecoder().decode(pc.files.get("C:\\out.html"));
    expect(/<title>([^<]*)/.exec(html)?.[1]).toBe("提案");
    expect(html).not.toContain("taro");
  });
  it("まだファイルの無い資料は、1 枚目の題名を名前にする（ファイル名に使えない文字は除く）", async () => {
    await act(async () => { c.openDoc({ deck: parseMd("# 売上/費用 計画\n\n- a\n"), templateData: template, templateName: "t", mdText: "", filePath: null }); });
    await act(async () => { await c.handleExportHtml(); await c.handleSave(); });
    expect(pc.asked).toEqual(["売上 費用 計画.html", "売上 費用 計画.md"]);
  });
});

describe("4. 同じファイルをもう一度開く", () => {
  it("変わっていなければ開いているタブへ。外で書き換わっていれば新しいタブ", async () => {
    await open();
    const [n, id] = [c.docs.length, c.activeId];
    await act(async () => c.switchDoc(c.docs[0].id));
    await act(() => c.handleOpenProjectFile(FILE));
    expect([c.docs.length, c.activeId]).toEqual([n, id]);
    await put(MD, "2026-12-28T01:00:00.000Z");
    await act(() => c.handleOpenProjectFile(FILE));
    expect(c.docs.length).toBe(n + 1);
  });
});

describe("5. キー", () => {
  function Keys({ keys }: { keys: FileKeys | null }) { useFileKeys(keys); return null; }
  const press = (key: string, extra: KeyboardEventInit = {}) => { const e = new KeyboardEvent("keydown", { key, ctrlKey: true, cancelable: true, bubbles: true, ...extra }); window.dispatchEvent(e); return e.defaultPrevented; };
  it("Ctrl+S は入力が届くのを待って 1 回だけ保存する。原稿の窓が前にある間は何もしないが、ブラウザの保存も出さない", async () => {
    vi.useFakeTimers();
    const got: string[] = [];
    const keys = { save: () => got.push("save"), saveAs: () => got.push("as"), open: () => got.push("open") };
    await act(async () => root.render(<Keys keys={keys} />));
    expect(press("s")).toBe(true); press("s");
    expect(got).toEqual([]);
    vi.advanceTimersByTime(400);
    press("S", { shiftKey: true }); vi.advanceTimersByTime(400);
    press("o");
    expect(got).toEqual(["save", "as", "open"]);
    expect(press("a")).toBe(false);
    await act(async () => root.render(<Keys keys={null} />));
    expect(press("s")).toBe(true); vi.advanceTimersByTime(400);
    expect(got).toHaveLength(3);
  });
});
