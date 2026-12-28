// @vitest-environment jsdom
/**
 * recovery.test.tsx — 異常終了しても、保存していない資料が残る（デスクトップ）。
 *  1. 変更から少し待って控えを書く。変更が続いても一定時間ごとに書く。前の控えは新しいものを書き終えてから消す。
 *  2. 保存した・閉じた・アプリを普通に終えたときは控えを残さない。
 *  3. 次の起動で聞く。戻すと「未保存」のまま開き、保存すると元のファイルに書く。破棄すると消える。
 *  4. 書けないときは 1 回だけ知らせる。壊れた控えは、開けないと知らせて残す。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import "../src/i18n";
import ja from "../src/i18n/locales/ja.json";

const pc = vi.hoisted(() => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}; // commands.ts looks at it when it loads
  return { files: new Map<string, Uint8Array>(), broken: false };
});
vi.mock("@tauri-apps/plugin-fs", () => {
  const read = (p: string) => { const b = pc.files.get(p); if (!b) throw `not found: ${p}`; return b; };
  const write = async (p: string, b: Uint8Array) => { if (pc.broken) throw "disk full"; pc.files.set(p, b); };
  return {
    BaseDirectory: { AppLocalData: 15 },
    exists: async () => pc.files.size > 0,
    mkdir: async () => {},
    readDir: async () => [...pc.files.keys()].map((p) => ({ name: p.split("/")[1] })),
    readFile: async (p: string) => read(p),
    readTextFile: async (p: string) => new TextDecoder().decode(read(p)),
    writeFile: write,
    writeTextFile: (p: string, s: string) => write(p, new TextEncoder().encode(s)),
    remove: async (p: string) => { read(p); pc.files.delete(p); },
  };
});

import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { openProject } from "../src/engine/project-io";
import { parseMd } from "../src/engine/md-parser";
import { useDocumentStore } from "../src/components/useDocumentStore";
import { forgetCopies, MAX_WAIT_MS, QUIET_MS, useRecovery, type Recovery } from "../src/components/useRecovery";
import RecoveryDialog from "../src/components/RecoveryDialog";
import { isUnsaved } from "../src/components/unsaved";
import { resetRecoveryForTest } from "../src/ipc/recovery-store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const realTimeout = setTimeout;
const md = (n: string) => `# 計画\n\n- ${n}\n`;
const FILE = "C:\\資料\\提案.scft";
let template: TemplateData;
let root: Root | null = null;
let box: HTMLElement;
let s: ReturnType<typeof useDocumentStore>;
let r: Recovery;
const said: string[] = [];
const notify = (m: string) => void said.push(m);
function App() {
  const store = useDocumentStore();
  const recovery = useRecovery({ docs: store.docs, openDoc: store.openDoc, notify });
  useEffect(() => { s = store; r = recovery; });
  return <RecoveryDialog {...recovery} />;
}
const copies = () => [...pc.files.keys()].filter((p) => p.endsWith(".scft"));
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); await vi.waitFor(() => {}, { timeout: 50 }); });
/** bundling runs on real timers inside JSZip: turn the fake clock until the round is done. */
const settle = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await later(5); expect(ok()).toBe(true); };
const start = async () => { box = document.body.appendChild(document.createElement("div")); root = createRoot(box); await act(async () => root!.render(<App />)); await later(1); };
/** the process dies: nothing gets to clean up */
const crash = async () => { await act(async () => root!.unmount()); box.remove(); root = null; await new Promise((ok) => realTimeout(ok, 60)); resetRecoveryForTest(); }; // 60 ms: a write under way in the dead "process" must not reach the next one
const edit = (n: string) => act(async () => s.setDeck(parseMd(md(n)), "commit"));
const heading = async (p: string) => JSON.stringify((await openProject(pc.files.get(p)!)).deck);

beforeAll(async () => { template = await loadTemplate(new Uint8Array(readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")))); });
beforeEach(async () => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }); pc.files.clear(); pc.broken = false; said.length = 0; resetRecoveryForTest(); await start(); });
afterEach(async () => { if (root) await crash(); vi.useRealTimers(); });
const openFile = () => act(async () => void s.openDoc({ deck: parseMd(md("元")), templateData: template, templateName: "t", filePath: FILE, title: "提案" }));

describe("1. 控えを書く", () => {
  it("保存済みの間は書かず、変えると書き、次の控えは前のものと入れ替わる", async () => {
    await openFile();
    await later(QUIET_MS + 50);
    expect(copies()).toEqual([]);
    await edit("一回目");
    await later(QUIET_MS);
    await settle(() => copies().length === 1);
    const [first] = copies();
    await edit("二回目");
    await later(QUIET_MS);
    await settle(() => copies().length === 1 && copies()[0] !== first);
    expect(await heading(copies()[0])).toContain("二回目");
    expect(pc.files.size).toBe(2); // .scft and its .json
  });
  it("書き続けていても、待つのは長くて MAX_WAIT_MS", async () => {
    await openFile();
    for (let t = 0; t <= MAX_WAIT_MS; t += 1000) { await edit(`x${t}`); await later(1000); }
    await settle(() => copies().length === 1);
  });
});

describe("2. 残さない", () => {
  const withCopy = async () => { await openFile(); await edit("変更"); await later(QUIET_MS); await settle(() => copies().length === 1); };
  it("保存した", async () => {
    await withCopy();
    await act(async () => s.markSaved(s.activeId, { deck: s.deck, templateData: s.templateData }));
    await later(QUIET_MS);
    await settle(() => pc.files.size === 0);
  });
  it("タブを閉じた", async () => {
    await withCopy();
    await act(async () => s.closeDoc(s.activeId));
    await later(QUIET_MS);
    await settle(() => pc.files.size === 0);
  });
  it("アプリを普通に終えた。その後に遅れて書かれることもない", async () => {
    await withCopy();
    await edit("終える直前");
    await act(async () => { await forgetCopies(); });
    await later(QUIET_MS * 2);
    expect(pc.files.size).toBe(0);
  });
});

describe("3. 次の起動", () => {
  const leave = async () => { await openFile(); await edit("消えたら困る"); await later(QUIET_MS); await settle(() => copies().length === 1); await crash(); await start(); await settle(() => r.offer !== null); };
  const button = (name: string) => [...box.querySelectorAll("button")].find((b) => b.textContent === name)!;
  it("戻す: 名前と元のファイルを覚えたまま、未保存で開く。控えは保存するまで残る", async () => {
    await leave();
    expect(box.querySelector("[role=dialog]")?.textContent).toContain("提案");
    await act(async () => button(ja.recovery.restore).click());
    await settle(() => s.docs.length === 2);
    const d = s.docs.find((x) => x.id === s.activeId)!;
    expect([d.title, d.filePath, isUnsaved(d)]).toEqual(["提案", FILE, true]);
    expect(JSON.stringify(d.history.present)).toContain("消えたら困る");
    await later(QUIET_MS * 2);
    expect(copies()).toHaveLength(1);
    await act(async () => s.markSaved(d.id, { deck: d.history.present, templateData: d.templateData }));
    await later(QUIET_MS);
    await settle(() => pc.files.size === 0);
  });
  it("破棄する: 消えて、もう聞かない", async () => {
    await leave();
    await act(async () => button(ja.recovery.discard).click());
    await settle(() => pc.files.size === 0);
    expect(r.offer).toBeNull();
  });
  it("答えずにアプリを終えたら、次も聞く", async () => {
    await leave();
    await act(async () => { await forgetCopies(); });
    expect(copies()).toHaveLength(1);
  });
});

describe("4. 失敗", () => {
  it("書いている途中で落ちた: 書き終えた控えのうち新しいものを出し、残りは片づける", async () => {
    await crash();
    const info = new TextEncoder().encode(JSON.stringify({ title: "提案", filePath: FILE }));
    pc.files.set("recovery/x-5.scft", new Uint8Array([1])); pc.files.set("recovery/x-5.json", info); // replaced, not yet removed
    pc.files.set("recovery/x-7.scft", new Uint8Array([1])); pc.files.set("recovery/x-7.json", info);
    pc.files.set("recovery/x-9.scft", new Uint8Array([1])); // cut off
    await start(); await settle(() => r.offer !== null);
    expect(r.offer).toEqual([{ id: "x", at: 7, file: "x-7.scft", title: "提案", filePath: FILE }]);
    expect([...pc.files.keys()].sort()).toEqual(["recovery/x-7.json", "recovery/x-7.scft"]);
  });
  it("書けないときは 1 回だけ知らせる", async () => {
    await openFile();
    pc.broken = true;
    await edit("a"); await later(QUIET_MS); await settle(() => said.length === 1);
    await edit("b"); await later(QUIET_MS * 2); await later(50);
    expect(said).toEqual([ja.recovery.keepFailed.replace("{{error}}", "disk full")]);
  });
  it("壊れた控えは、開けないと知らせて残す", async () => {
    await crash();
    pc.files.set("recovery/x-5.scft", new Uint8Array([1]));
    await start(); await settle(() => r.offer !== null);
    await act(async () => { await r.restore(); });
    expect(said).toHaveLength(1);
    expect(copies()).toHaveLength(1);
  });
});
