// @vitest-environment jsdom
/**
 * collab-docs-live.test.tsx — #1008 段階 2（ADR-0047 D2・D5、#1012・#1034）: 画面の側の配線（App が使う useDeckController ＋
 * useCollabDocs）を、本物の協働ホストにつないで動かす。偽物は Tauri の口（起動・鍵束）だけで、AI は 2 本目の接続で操作する。
 *  - つないだだけでは、開いている資料はホストに載らない。
 *  - 「AI に共有」→ 共有コードで、その資料だけが使える。AI の変更がそのタブに映り、終えると手元の資料に戻る。
 *  - AI が作った資料: 空の画面ならそのタブに 1 つだけ（#1034）、何か開いていれば裏のタブに。
 *  - AI からの依頼には、前に出ていないタブも渡せる。
 *  - 使える AI がいなくなった資料・停止: 最後の内容つきで手元に戻る。
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "fs";
import { resolve } from "path";
import i18n from "../src/i18n";
import ja from "../src/i18n/locales/ja.json";
import { parseMd } from "../src/engine/md-parser";
import { deckTitle } from "../src/engine/md-serializer";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { useDeckController } from "../src/components/useDeckController";
import { useCollabDocs } from "../src/components/useCollabDocs";
import { tabTitle } from "../src/components/tab-title";
import { useInsertImage } from "../src/components/useInsertImage";
import { isUnsaved } from "../src/components/unsaved";
import { openProject } from "../src/engine/project-io";
import { createCollabHost, type CollabHost } from "../src/mcp/host";
import { CollabClient } from "../src/ipc/collab-client";

const h = vi.hoisted(() => ({ host: null as unknown as { url: string; token: string; guiToken: string } }));
const win = vi.hoisted(() => ({ close: null as null | ((e: { preventDefault: () => void }) => Promise<void>), destroyed: 0, files: [] as Uint8Array[] }));
vi.mock("../src/ipc/commands", async (orig) => ({ ...(await orig<object>()), runningInTauri: () => true, saveBinaryFile: async (b: Uint8Array) => { win.files.push(b); return true; } }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ onCloseRequested: async (f: typeof win.close) => { win.close = f; return () => {}; }, destroy: async () => void win.destroyed++ }) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (cmd: string) => (cmd === "start_collab" ? { url: h.host.url, token: h.host.token, guiToken: h.host.guiToken } : undefined) }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: (...a: Parameters<typeof fetch>) => fetch(...a) }));
vi.mock("../src/ipc/client-grants-store", async (orig) => ({ ...(await orig<object>()), loadClientGrants: async () => [], addClientGrant: async () => {}, removeClientGrant: async () => {} }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Wired = { dropImage: (url: string) => Promise<void> } & { c: ReturnType<typeof useDeckController> } & ReturnType<typeof useCollabDocs>;
const notes: string[] = [];
const notify = (m: string) => void notes.push(m);
const noBytes = async () => new Uint8Array();
const noMasters: never[] = [];
let w: Wired;
/** App と同じ配線（ロックと橋渡しを ref に写すところまで）。 */
function Wiring() {
  const c = useDeckController();
  const docs = useCollabDocs({ controller: c, masters: noMasters, getMasterBytes: noBytes, notify });
  const { editLockedRef, collabRef } = c;
  const { tabs, bridge } = docs;
  useEffect(() => {
    editLockedRef.current = tabs.locked;
    collabRef.current = bridge;
  }, [tabs.locked, bridge, editLockedRef, collabRef]);
  const dropImage = useInsertImage(c.handleInsertImage, notify);
  useEffect(() => { w = { c, dropImage, ...docs }; });
  return null;
}

const FIXTURE = resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx");
const templateBytes = new Uint8Array(readFileSync(FIXTURE));
let template: TemplateData;
let host: CollabHost;
let ai: CollabClient;
let root: Root | null = null;

const until = async (what: string, ok: () => boolean) => {
  for (let i = 0; i < 200; i++) {
    if (ok()) return;
    await act(async () => new Promise((r) => setTimeout(r, 25)));
  }
  throw new Error(`timed out: ${what}`);
};
const tab = (id: string) => w.c.docs.find((d) => d.id === id)!;
const front = () => tab(w.c.activeId);
const titles = (id: string) => tab(id).history.present?.slides.map((s) => deckTitle({ slides: [s] } as never));
const onHost = () => host.registry.list().map((d) => deckTitle(host.registry.get(d.docId).session.deck));
const onHostTitles = (n: number) => host.registry.get(host.registry.list()[n].docId).session.deck!.slides.map((s) => deckTitle({ slides: [s] } as never));
const codeOf = (text: string) => /共有コード: (\S+)/.exec(text)![1];
const call = <T,>(name: string, args: Record<string, unknown> = {}) => ai.callTool<T>(name, args);
const refused = (name: string, args: Record<string, unknown>) => call<{ code?: string }>(name, args).then((r) => r?.code ?? "went through", (e: Error & { code?: string }) => e.code ?? e.message);

/** 前のタブに資料を置く。 */
const fill = (md: string) => act(async () => { await w.c.applyMasterBytes(templateBytes, "t.pptx"); w.c.setDeck(parseMd(md), "commit"); });
/** 前の資料を共有し、AI が受け取る。返り値は AI の docId。 */
async function shareFront(): Promise<string> {
  let text = "";
  await act(async () => { text = (await w.sharing.share())!.text; });
  return (await call<{ docId: string }>("request_document", { shareCode: codeOf(text) })).docId;
}

// The host pushes events between the awaits of a test: that update is the point here, not a mistake to warn about.
const realError = console.error;
beforeAll(() => { console.error = (...a: unknown[]) => { if (!String(a[0]).includes("not wrapped in act")) realError(...a); }; });
afterAll(() => { console.error = realError; });

beforeEach(async () => {
  await i18n.changeLanguage("ja");
  template ??= await loadTemplate(templateBytes);
  notes.length = 0;
  Object.assign(win, { destroyed: 0, files: [] });
  host = await createCollabHost({ port: 0, hostJsonPath: null, requireClientApproval: false, requestWaitMs: 5000 });
  h.host = host;
  ai = new CollabClient({ url: host.url, token: host.token, as: "direct-ai" });
  await ai.connect();
  const el = document.createElement("div");
  root = createRoot(el);
  await act(async () => root!.render(<Wiring />));
  await until("connected", () => w.collab.status === "connected" && w.collab.grantsRead);
});
afterEach(async () => {
  await act(async () => root?.unmount());
  await ai.close().catch(() => {});
  await host.close();
});

describe("ADR-0047 段階 2: 画面の側", () => {
  it("AI がつないで呼んでも、開いている資料はホストに載らず、編集は止まらない", async () => {
    await fill("# 社外秘");
    expect(await call("list_documents")).toMatchObject({ documents: [] });
    await until("ai active", () => w.collab.aiActive);
    expect(host.registry.list()).toEqual([]);
    expect(w.tabs.locked).toBe(false);
  });

  it("「AI に共有」→ その資料だけ使える → AI の変更が映る → 終えると手元に戻り、AI はもう使えない", async () => {
    await fill("# 四半期報告\n\n---\n\n# 二枚目");
    const id = w.c.activeId;
    let text = "";
    await act(async () => { text = (await w.sharing.share())!.text; });
    expect(text).toContain("『四半期報告』"); // 名前の無いタブは、最初のスライドの題名で呼ぶ
    expect(w.tabs.locked).toBe(true);
    const got = await call<{ docId: string; title: string; slideCount: number }>("request_document", { shareCode: codeOf(text) });
    expect(got).toMatchObject({ title: "四半期報告", slideCount: 2 });
    expect(got.docId).not.toBe(front().hostDocId);
    expect(await refused("request_document", { shareCode: codeOf(text) })).toBe("share-code-invalid"); // 1 回だけ

    await call("set_slide_markdown", { docId: got.docId, index: 1, markdown: "# AI が直した" });
    await until("the AI's edit shows", () => titles(id)?.[1] === "AI が直した");
    await until("the permission shows", () => w.collab.approvals?.sharing?.documents[0]?.permissions.length === 1);

    await act(async () => w.sharing.end!());
    expect(front().hostDocId).toBeUndefined();
    expect(w.tabs.locked).toBe(false);
    expect(titles(id)).toEqual(["四半期報告", "AI が直した"]);
    expect(notes).toEqual([ja.collab.sharingEnded]);
    expect(await refused("get_deck", { docId: got.docId })).toBe("document-not-shared");
  });

  it("載せている間に編集しても失わない（新しい内容で載せ直す）", async () => {
    await fill("# 前");
    let sharing: Promise<unknown>;
    await act(async () => { sharing = w.sharing.share(); });
    await act(async () => { w.c.setDeck(parseMd("# 後"), "commit"); });
    await act(async () => { await sharing; });
    expect(titles(w.c.activeId)).toEqual(["後"]);
    expect(onHost()).toEqual(["後"]);
  });

  it("共有中に打った文字は、終えても残る（送る前でも）", async () => {
    await fill("# 題");
    await shareFront();
    await act(async () => w.c.handleSlideUpdate(0, parseMd("# 打っている途中").slides[0]));
    await act(async () => w.sharing.end!());
    expect(titles(w.c.activeId)).toEqual(["打っている途中"]);
  });

  it("空の画面で AI が作った資料は、そのタブに 1 つだけ（#1034）。次に作った資料は裏のタブ", async () => {
    const first = w.c.activeId;
    const templateBase64 = readFileSync(FIXTURE).toString("base64");
    const a = await call<{ docId: string }>("new_project", { templateBase64, markdown: "# AI の資料" });
    await until("a tab shows it", () => w.c.docs.some((d) => d.hostDocId));
    await until("settled", () => titles(first)?.[0] === "AI の資料");
    await call("new_project", { templateBase64, markdown: "# 二つ目" });
    await until("second tab", () => w.c.docs.length === 2);
    await act(async () => new Promise((r) => setTimeout(r, 1500))); // 次の定期の読み直しでも増えない
    expect(w.c.docs.map((d) => titles(d.id)?.[0])).toEqual(["AI の資料", "二つ目"]);
    expect(w.c.activeId).toBe(first);

    // AI が返した資料は、使える AI がいなくなるので、ひとりでに手元の資料に戻る
    await call("close_document", { docId: a.docId });
    await until("taken back", () => tab(first).hostDocId === undefined);
    expect(notes).toEqual([ja.collab.sharingEndedUnused]);
    expect(titles(first)).toEqual(["AI の資料"]);
    expect(w.c.docs[1].hostDocId).toBeDefined(); // もう 1 つは共有のまま
  });

  it("AI からの依頼: 前に出ていないタブを渡せる。渡さなければ何も載らない", async () => {
    await fill("# 裏の資料");
    const back = w.c.activeId;
    await act(async () => { w.c.openDoc({ deck: parseMd("# 前の資料"), templateData: template, title: "前.scft" }); });
    expect(w.sharing.tabs.map((x) => x.title)).toEqual(["前.scft", "裏の資料"]);

    const asked = call<{ docId: string; title: string }>("request_document", { reason: "表紙を直す" });
    await until("the dialog", () => w.collab.approvals?.sharing?.requests.length === 1);
    const req = w.collab.approvals!.sharing!.requests[0];
    expect(req.reason).toBe("表紙を直す");
    await act(async () => w.sharing.answer(req.requestId, back));
    const got = await asked;
    expect(got.title).toBe("裏の資料");
    expect(tab(back).hostDocId).toBeDefined();
    expect(front().hostDocId).toBeUndefined();

    const again = refused("request_document", {});
    await until("the dialog", () => w.collab.approvals?.sharing?.requests.length === 1);
    await act(async () => w.sharing.answer(w.collab.approvals!.sharing!.requests[0].requestId, null));
    expect(await again).toBe("document-access-denied");
    expect(host.registry.list()).toHaveLength(1);
  });

  it("タブを替えた直後でも、打った文字は元の資料に届く（ほかの共有中の資料に混ざらない）", async () => {
    await fill("# A");
    const a = w.c.activeId;
    const docA = await shareFront();
    await act(async () => { w.c.openDoc({ deck: parseMd("# B"), templateData: template, title: "B" }); });
    const docB = await shareFront();
    await act(async () => w.c.switchDoc(a));
    await act(async () => w.c.handleSlideUpdate(0, parseMd("# A を直した").slides[0]));
    await act(async () => w.c.switchDoc(w.c.docs[1].id));
    await until("A has it", () => onHost()[0] === "A を直した");
    expect(await call("get_slide_markdown", { docId: docA, index: 0 })).toContain("A を直した");
    expect(await call("get_slide_markdown", { docId: docB, index: 0 })).toContain("# B");
    expect(notes).toEqual([]);
  });

  it("停止: 裏のタブの資料も、AI の最後の変更つきで手元に戻る", async () => {
    await fill("# A");
    const a = w.c.activeId;
    const docA = await shareFront();
    await act(async () => { w.c.openDoc({ deck: parseMd("# B"), templateData: template, title: "B" }); });
    await call("set_slide_markdown", { docId: docA, index: 0, markdown: "# A（AI）" });
    expect(titles(a)).toEqual(["A"]); // 裏のタブにはまだ映っていない
    await act(async () => w.collab.stop());
    expect(titles(a)).toEqual(["A（AI）"]);
    expect(w.c.docs.every((d) => d.hostDocId === undefined)).toBe(true);
    expect(w.collab.status).toBe("idle");
  });

  it("打っている途中に AI が前のスライドを消しても、入力は自分のスライドに残り、ホストでも正しいスライドに届く（#1019）", async () => {
    await fill("# 一\n\n---\n\n# 二\n\n---\n\n# 三");
    const id = w.c.activeId;
    const docId = await shareFront();
    await act(async () => w.c.handleSlideUpdate(1, parseMd("# 二を打っている").slides[0]));
    await call("delete_slide", { docId, index: 0 });
    await until("the AI's change shows", () => titles(id)?.length === 2);
    expect(titles(id)).toEqual(["二を打っている", "三"]);
    await until("sent", () => onHostTitles(0)[0] === "二を打っている");
    expect(onHostTitles(0)).toEqual(["二を打っている", "三"]);
    expect(notes).toEqual([]);
  });

  it("打った文字を送る瞬間に AI が同じスライドを書いても、打った文字が残り、ホストに届く（#1304）", async () => {
    await fill("# 一\n\n---\n\n# 二");
    const id = w.c.activeId;
    await shareFront();
    // AI の書き込みがホストで確定し、画面がそれを知る前に、入力の送信が始まる。
    const entry = host.registry.get(host.registry.list()[0].docId);
    entry.session.deck = parseMd("# AI の版\n\n---\n\n# 二");
    entry.history = { ...entry.history, present: entry.session.deck };
    entry.rev += 1;
    await act(async () => w.c.handleSlideUpdate(0, parseMd("# 人が打った").slides[0], "commit"));
    await until("sent", () => onHostTitles(0)[0] === "人が打った");
    expect(titles(id)).toEqual(["人が打った", "二"]);
    await act(async () => new Promise((r) => setTimeout(r, 1500))); // 次の読み直しの後も
    expect(titles(id)).toEqual(["人が打った", "二"]);
    expect(notes).toEqual([]);
  });

  it("共有中に画像を貼り付けると、貼り付けたとは言わず、追加できない理由を知らせる（#1307）", async () => {
    vi.stubGlobal("Image", class { naturalWidth = 4; naturalHeight = 3; onload?: () => void; set src(_: string) { queueMicrotask(() => this.onload?.()); } });
    const paste = async () => {
      const e = Object.assign(new Event("paste", { cancelable: true }), { clipboardData: { items: [{ type: "image/png", getAsFile: () => new Blob(["x"], { type: "image/png" }) }] } });
      const before = notes.length;
      await act(async () => void window.dispatchEvent(e));
      await until("told", () => notes.length > before);
      return notes.at(-1);
    };
    try {
      expect(await paste()).toBe(ja.app.imageNoSlide);
      await fill("# 題");
      await shareFront();
      expect(await paste()).toBe(ja.app.imageWhileShared);
      await act(async () => w.dropImage("data:image/png;base64,eA=="));
      expect(notes.at(-1)).toBe(ja.app.imageWhileShared);
      expect(front().history.present!.slides[0].image).toBeUndefined();
      await act(async () => w.sharing.end!());
      expect(await paste()).toBe(ja.app.imagePasted);
      expect(front().history.present!.slides[0].image?.src).toMatch(/^data:image\/png/);
      await act(async () => w.dropImage("data:image/png;base64,eA=="));
      expect(notes.at(-1)).toBe(ja.app.imageInserted);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("テンプレートから AI が作った資料は、中身が書かれると、どのタブでも 1 枚目の題名になる（#1303）", async () => {
    await fill("# 手元の資料");
    const { templateId } = await call<{ templateId: string }>("create_template", {});
    const { docId } = await call<{ docId: string }>("use_template", { id: templateId });
    await until("its tab", () => w.c.docs.length === 2);
    const back = () => w.c.docs[1];
    const made = tabTitle(back());
    expect(made).not.toBe("Untitled");
    await call("set_deck_markdown", { docId, markdown: "# 四半期レビュー" });
    await until("named", () => tabTitle(back()) === "四半期レビュー"); // 裏のタブのまま
    expect(await call("list_documents", { docId })).toMatchObject({ documents: [{ title: "四半期レビュー" }] });
    await act(async () => w.c.markSaved(back().id, { deck: null, templateData: null }, { filePath: "/x/人の名前.scft", title: "人の名前.scft" }));
    await call("set_deck_markdown", { docId, markdown: "# 別の題名" });
    await act(async () => new Promise((r) => setTimeout(r, 1500)));
    expect(tabTitle(back())).toBe("人の名前.scft");
  });

  it("裏のタブの資料を AI が変えると、そのタブに印と名前が付き、前に出すと消える（#1011）", async () => {
    await fill("# A");
    const a = w.c.activeId;
    const docA = await shareFront();
    const mark = () => w.marks.get(tab(a).hostDocId!);
    await until("read", () => mark()?.unseen === false);
    await act(async () => { w.c.openDoc({ deck: parseMd("# B"), templateData: template, title: "B" }); });
    await call("set_slide_markdown", { docId: docA, index: 0, markdown: "# A（AI）" });
    await until("marked", () => mark()?.unseen === true);
    expect(mark()!.users).toHaveLength(1);
    await act(async () => w.c.switchDoc(a));
    await until("seen", () => mark()?.unseen === false && titles(a)?.[0] === "A（AI）");
  });
});

describe("#1033 × 共有: 閉じる前の確認は、ホストにある最新の内容で決める", () => {
  const markFrontSaved = () => act(async () => w.c.markSaved(w.c.activeId, { deck: front().history.present, templateData: front().templateData }));
  const closeWindow = () => { void win.close!({ preventDefault: () => {} }); };

  it("保存済みの資料を裏のタブで AI が変えたら聞き、「保存する」は AI の変更ごと保存する", async () => {
    await fill("# 報告");
    await markFrontSaved();
    const docId = await shareFront();
    await act(async () => void w.c.createDoc());
    await call("set_slide_markdown", { docId, index: 0, markdown: "# 裏で AI が直した" });
    closeWindow();
    await until("the question", () => w.closeGuard.ask !== null);
    expect(win.destroyed).toBe(0);
    await call("set_slide_markdown", { docId, index: 0, markdown: "# 聞いている間にも直した" });
    await act(async () => w.closeGuard.answer("save"));
    await until("closed", () => win.destroyed === 1);
    expect(deckTitle((await openProject(win.files[0])).deck)).toBe("聞いている間にも直した");
  });

  it("AI が保存した後なら聞かずに閉じる", async () => {
    await fill("# 報告");
    const docId = await shareFront();
    await call("set_slide_markdown", { docId, index: 0, markdown: "# AI が直した" });
    await call("save_project", { docId, includeBase64: true });
    closeWindow();
    await until("closed", () => win.destroyed === 1);
    expect(win.files).toEqual([]);
  });

  it("共有を終えた後: 変わっていなければ保存済みのまま、AI が変えて保存していなければ未保存、AI が保存していれば保存済み", async () => {
    await fill("# 報告");
    await markFrontSaved();
    await shareFront();
    await act(async () => w.sharing.end!());
    expect(isUnsaved(front())).toBe(false);

    const docId = await shareFront();
    await call("set_slide_markdown", { docId, index: 0, markdown: "# AI が直した" });
    await act(async () => w.sharing.end!());
    expect(isUnsaved(front())).toBe(true);

    const again = await shareFront();
    await call("set_slide_markdown", { docId: again, index: 0, markdown: "# もう一度" });
    await call("save_project", { docId: again, includeBase64: true });
    await act(async () => w.sharing.end!());
    expect(isUnsaved(front())).toBe(false);
  });
});
