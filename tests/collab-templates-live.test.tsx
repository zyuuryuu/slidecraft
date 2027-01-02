// @vitest-environment jsdom
/**
 * collab-templates-live.test.tsx — #1318: 画面のテンプレート一覧（useMasterRegistry）が、AI の最初の呼び出しの後に変わっても
 * AI に届くこと。本物の協働ホストと 2 本目の接続（AI）で確かめる。偽物は Tauri の口と、内蔵テンプレートの取得（失敗させる）だけ。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "fs";
import { resolve } from "path";
import { useCollab } from "../src/components/useCollab";
import { useMasterRegistry, type MasterEntry } from "../src/components/useMasterRegistry";
import { createTemplateFeed } from "../src/components/collab-seed";
import { createCollabHost, type CollabHost } from "../src/mcp/host";
import { CollabClient } from "../src/ipc/collab-client";

const h = vi.hoisted(() => ({ host: null as unknown as { url: string; token: string; guiToken: string } }));
vi.mock("../src/ipc/commands", async (orig) => ({ ...(await orig<object>()), runningInTauri: () => true }));
vi.mock("../src/ipc/master-store", () => ({ loadPersistedMasters: async () => [], persistMaster: async () => {}, unpersistMaster: async () => {} }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (cmd: string) => (cmd === "start_collab" ? { url: h.host.url, token: h.host.token, guiToken: h.host.guiToken } : undefined) }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: (...a: Parameters<typeof fetch>) => fetch(...a) }));
vi.mock("../src/ipc/client-grants-store", async (orig) => ({ ...(await orig<object>()), loadClientGrants: async () => [] }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const bytes = new Uint8Array(readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")));
type Wired = { reg: ReturnType<typeof useMasterRegistry>; collab: ReturnType<typeof useCollab> };
let w: Wired;
function Wiring() {
  const reg = useMasterRegistry();
  const collab = useCollab({ applyDeck: () => {}, masters: reg.masters, getMasterBytes: reg.getBytes });
  useEffect(() => { w = { reg, collab }; });
  return null;
}

describe("#1318: 後から変えたテンプレートの一覧", () => {
  let host: CollabHost;
  let ai: CollabClient;
  let root: Root;
  const until = async (what: string, ok: () => boolean | Promise<boolean>) => {
    for (let i = 0; i < 120; i++) {
      if (await ok()) return;
      await act(async () => new Promise((r) => setTimeout(r, 25)));
    }
    throw new Error(`timed out: ${what}`);
  };
  const names = async () => (await ai.callTool<{ templates: { name: string }[] }>("list_templates")).templates.map((t) => t.name);

  beforeEach(async () => {
    host = await createCollabHost({ port: 0, hostJsonPath: null, requireClientApproval: false });
    h.host = host;
    ai = new CollabClient({ url: host.url, token: host.token, as: "direct-ai" });
    await ai.connect();
    root = createRoot(document.createElement("div"));
    await act(async () => root.render(<Wiring />));
    await until("connected", () => w.collab.status === "connected" && w.collab.grantsRead);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    await ai.close().catch(() => {});
    await host.close();
  });

  it("AI が使い始めた後に取り込んだものが一覧に出て使え、削除したものは消えて使えない", async () => {
    let first!: MasterEntry;
    await act(async () => { first = w.reg.importMaster("最初から", bytes); });
    expect(await names()).toEqual(["最初から"]); // the first call waits for the list
    await until("ai active", () => w.collab.aiActive);

    let later!: MasterEntry;
    await act(async () => { later = w.reg.importMaster("後から", bytes); });
    await until("the new one is listed", async () => (await names()).join() === "最初から,後から");
    expect(await ai.callTool("use_template", { id: later.id, markdown: "# 題" })).toMatchObject({ docId: expect.any(String) });

    await act(async () => { w.reg.removeMaster(first.id); });
    await until("the removed one is gone", async () => (await names()).join() === "後から");
    const refused = await ai.callTool<{ code?: string }>("use_template", { id: first.id }).catch((e: { code?: string }) => e);
    expect(refused.code).toBe("unknown-template");

    await act(async () => { w.reg.removeMaster(later.id); }); // the last one: an empty list is sent too
    await until("nothing left", async () => (await names()).length === 0);
  });
});

describe("createTemplateFeed: 送る順番", () => {
  const entry = (id: string): MasterEntry => ({ id, name: id, builtin: false });
  const getMasterBytes = async (id: string) => { if (id === "bad") throw new Error("unreadable"); return new Uint8Array([1]); };
  const setup = () => {
    const sent: string[][] = [];
    const release: ((e?: Error) => void)[] = [];
    const callTool = <T,>(_n: string, a?: Record<string, unknown>) => {
      sent.push((a!.templates as { id: string }[]).map((t) => t.id));
      return new Promise<T>((ok, ng) => release.push((e) => (e ? ng(e) : ok(undefined as T))));
    };
    return { sent, release, push: createTemplateFeed({ callTool, getMasterBytes }) };
  };
  const tick = () => new Promise((r) => setTimeout(r, 5));

  it("前の一覧を送り終えるまで次を送らず、間に続けて変わったら最後の一覧だけを送る", async () => {
    const { sent, release, push } = setup();
    let settled = false;
    void push([entry("a")]).then(() => { settled = true; });
    await tick();
    void push([entry("a"), entry("b")]);
    void push([entry("c")]);
    await tick();
    expect(sent).toEqual([["a"]]);
    release[0]();
    await tick();
    expect(sent).toEqual([["a"], ["c"]]);
    expect(settled).toBe(false); // settles once the host has the latest list
    release[1]();
    await tick();
    expect(settled).toBe(true);
  });

  it("同じ一覧は送り直さない。失敗した後の次の一覧は届く。読めないものは除く", async () => {
    const { sent, release, push } = setup();
    const list = [entry("a"), entry("bad")];
    void push(list);
    void push(list);
    await tick();
    release[0](new Error("the host is busy"));
    await tick();
    expect(sent).toEqual([["a"]]);
    await push(list); // nothing to send: must not block what comes next
    void push([entry("b")]);
    await tick();
    expect(sent).toEqual([["a"], ["b"]]);
  });
});
