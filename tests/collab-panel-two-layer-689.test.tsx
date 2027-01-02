// @vitest-environment jsdom
/**
 * collab-panel-two-layer-689.test.tsx — #689: つないだ後の ✨ AI を 2 層にし、協働中に止まっているものを 1 か所で 1 行告げる。
 *
 *  1. 列の上段（CollabPanel）は「状態 1 行＋…」だけ（#952: 停止と接続の設定は「…」の中）。登録の手順・接続テスト・
 *     HTTP 直結・許可の一覧はここに描かず、「…」→「接続の設定」がつなぐ窓（ConnectDrawer・#978）で開く。
 *  2. 一度もつないでいないか（collabEverConnected）と、つなぐを押した記憶。つなぐ窓の中身は connect-drawer-978.test.tsx。
 *  3. 協働中は、止まっているものと理由（＋停止までロックは解けない）が通知枠（NoticeSlot）に 1 行・［停止］付きで出る。
 *     承認待ちの帯と同時に 2 本にはならない（同じ枠の中で切り替え、隠れた方は「+1」）。列の側には同じ文言を
 *     出さない（1 か所）。
 *  4. 承認待ちの件数は、列の状態行にも出る（2026-11-23 の申し送り）。
 *  5. （統括レビュー 要修正 a）停止・error・起動直後につなぐ窓が開かない／ちらつかない。useCollab を
 *     実際に動かし（Tauri と host の 2 本の接続だけ偽物）、状態の移り変わりを jsdom で追う。
 * 静的な描画は react-dom/server（先例 tests/collab-panel-stdio-front.test.tsx）、状態の移り変わりは jsdom。
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import "../src/i18n"; // init side-effect → useTranslation interpolates (ja default)
import ja from "../src/i18n/locales/ja.json";
import en from "../src/i18n/locales/en.json";
import AiHub from "../src/components/AiHub";
import CollabPanel from "../src/components/CollabPanel";
import CollabSetup from "../src/components/CollabSetup";
import NoticeSlot from "../src/components/NoticeSlot";
import { noticeSlotPlan } from "../src/components/notice-slot-plan";
import { STDIO_SNIPPET } from "../src/components/collab-panel-snippets";
import { collabEverConnected, loadConnectTried, saveConnectTried } from "../src/components/collab-panel-view";
import { useCollab } from "../src/components/useCollab";
import type { AiHostLists } from "../src/components/useAiHostLists";
import type { StoredGrant } from "../src/mcp/host-approval";

// ── 5. の偽物: Tauri（起動・停止）と host への 2 本の接続（デッキの射影・承認の窓口）、キーチェーンだけ。
// 承認の窓口は本物と同じ順で動く: start() で 1 回目のスナップショット（この時点の host はまだ許可を持たない＝grants []）
// → useCollab がキーチェーンの許可を loadGrants で渡す（渡しても自分からは知らせない）。
const h = vi.hoisted(() => ({
  tauri: false,
  hostGrants: [] as StoredGrant[],
  keychain: Promise.resolve([] as StoredGrant[]),
  proj: null as null | { onStatus: (s: string, d?: string) => void },
  targets: [] as (string | null)[],
  chan: null as null | { onView: (v: unknown) => void; onAiActive: () => void },
}));
vi.mock("../src/ipc/commands", async (orig) => ({ ...(await orig<object>()), runningInTauri: () => h.tauri }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string) => (cmd === "start_collab" ? { url: "http://127.0.0.1:1/mcp", token: "t", guiToken: "g" } : cmd === "ai_app_plans" ? [] : undefined),
}));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: async () => new Response() }));
vi.mock("../src/components/collab-seed", () => ({ createTemplateFeed: () => async () => {} }));
vi.mock("../src/ipc/client-grants-store", async (orig) => ({
  ...(await orig<object>()),
  loadClientGrants: () => h.keychain, addClientGrant: async () => {}, removeClientGrant: async () => {},
}));
vi.mock("../src/ipc/collab-projection", () => ({
  CollabProjection: class {
    constructor(private o: { onStatus: (s: string, d?: string) => void }) { h.proj = o; }
    async start() { this.o.onStatus("connected"); }
    async stop() {}
    setTargetDoc(id: string | null) { h.targets.push(id); }
  },
}));
vi.mock("../src/ipc/collab-approvals", () => ({
  CollabApprovals: class {
    constructor(private o: { onView: (v: unknown) => void; onAiActive: () => void }) { h.chan = o; }
    private snap() {
      const grants = h.hostGrants.map((g) => ({ key: g.clientId, name: g.name, version: g.version, fingerprint: g.clientId, kind: "adapter" }));
      return { pending: [], grants, denyAll: false, aiActive: false };
    }
    async start() { this.o.onView(this.snap()); }
    async stop() {}
    async refresh() { const v = this.snap(); this.o.onView(v); return v; }
    async loadGrants(g: StoredGrant[]) { h.hostGrants = g; }
    async reportSeed() {}
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const noop = () => {};
const noSharing = { activeId: "t", canShare: false, share: async () => undefined, titleOf: () => "" };
const grant = { key: "k1", name: "Claude Desktop", version: "1.0", fingerprint: "cid-0123", kind: "adapter" as const };
const base = { status: "connected" as const, onClose: noop, onStart: noop, onStop: noop, onOpenSetup: noop };
const MORE = 'data-testid="collab-more"';
const stopButtons = (html: string) => html.split(`>${ja.collabPanel.stopButton}</button>`).length - 1;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("#689 上の層: 協働を開始した後の最初の画面は「状態＋…」だけ", () => {
  const html = renderToStaticMarkup(<CollabPanel {...base} aiActive grants={[grant]} />);

  it("状態行（協働中・許可したクライアント名）と「…」が 1 つ。停止は「…」の中（#952）", () => {
    expect(html).toContain('data-testid="collab-status"');
    expect(html).toContain(ja.collabPanel.statusCollaborating);
    expect(html).toContain("Claude Desktop");
    expect(html.split(MORE).length - 1).toBe(1);
    expect(stopButtons(html)).toBe(0);
  });

  it("登録の手順・接続テスト・.mcpb・HTTP 直結・許可の一覧・追随の切り替えは畳まれて描かれない", () => {
    expect(html).not.toContain('data-testid="collab-setup"');
    expect(html).not.toContain(ja.connectTargets.title);
    expect(html).not.toContain(STDIO_SNIPPET);
    expect(html).not.toContain(ja.collabPanel.doctorButton);
    expect(html).not.toContain(ja.collabPanel.advancedHttpSummary);
    expect(html).not.toContain(ja.collabPanel.grantsSummary.replace("{{count}}", "1"));
    expect(html).not.toContain(ja.collabPanel.followAi);
  });

  it("止まっているものの 1 行はパネルに出さない（通知枠の 1 か所だけ）", () => {
    expect(html).not.toContain(ja.collabPanel.lockedNotice);
  });

  it("許可したクライアントがあれば（一度つないだ）、AI 待ちでも畳む", () => {
    const waiting = renderToStaticMarkup(<CollabPanel {...base} aiActive={false} grants={[grant]} />);
    expect(waiting).toContain(ja.collabPanel.waitingForAi);
    expect(waiting).not.toContain(STDIO_SNIPPET);
  });

  it("承認待ちの件数を状態行に出す", () => {
    const pending = renderToStaticMarkup(<CollabPanel {...base} aiActive grants={[grant]} pendingCount={2} />);
    expect(pending).toContain(ja.collabPanel.pendingCount.replace("{{count}}", "2"));
    expect(html).not.toContain(ja.collabPanel.pendingCount.replace("{{count}}", "0"));
  });
});

describe("#689 → #952 一度もつないでいないか", () => {
  afterEach(() => localStorage.clear());

  it("一度つないだか = 協働中 か 許可したクライアントがある", () => {
    expect(collabEverConnected({ locked: false, grants: undefined })).toBe(false);
    expect(collabEverConnected({ locked: false, grants: [] })).toBe(false);
    expect(collabEverConnected({ locked: true, grants: [] })).toBe(true);
    expect(collabEverConnected({ locked: false, grants: [grant] })).toBe(true);
  });

  it("つなぐを押したことを覚える（起動し直しても）。読めなくても「まだ押していない」で動く", () => {
    expect(loadConnectTried()).toBe(false);
    saveConnectTried();
    expect(loadConnectTried()).toBe(true);
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); } });
    expect(loadConnectTried()).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe("#689 通知枠: 協働中は止まっているものと理由を 1 行で", () => {
  const empty = { update: null, intake: { busy: null, result: null, onDismiss: noop }, adjust: null };

  it("共有中: 止まっているもの・理由・共有を終了するまで続くことを 1 本の帯に、［この資料の共有を終了］付きで（#1012）", () => {
    const html = renderToStaticMarkup(<NoticeSlot {...empty} collabLock={{ onEnd: noop }} />);
    expect(html).toContain('data-notice="collab"');
    expect(html).toContain(ja.collabPanel.lockedNotice);
    expect(html).toContain(`>${ja.collabPanel.endSharingButton}</button>`);
    expect(stopButtons(html)).toBe(0); // すべての AI を止める［停止］は「…」の中
    expect(renderToStaticMarkup(<NoticeSlot {...empty} collabLock={{}} />)).not.toContain("<button"); // 終えている途中は押せない
    expect((html.match(/role="(status|region)"/g) ?? []).length).toBe(1);
  });

  it("協働中でなければ出ない", () => {
    expect(renderToStaticMarkup(<NoticeSlot {...empty} collabLock={null} />)).toBe("");
  });

  it("承認待ちと同時でも帯は 1 本（承認待ちが先・協働中の 1 行は「+1」で待つ）", () => {
    expect(noticeSlotPlan({ approval: true, collab: true, adjusting: false, intake: false, update: true }))
      .toEqual({ shown: "approval", hidden: ["collab", "update"] });
    const html = renderToStaticMarkup(<NoticeSlot {...empty} approval={{ count: 1 }} collabLock={{ onEnd: noop }} />);
    expect(html).toContain('data-notice="approval"');
    expect(html).not.toContain(ja.collabPanel.lockedNotice);
    expect(html).toContain(">+1<");
  });

  it("ja / en の文言がそろっている（隠れた帯の名前も）", () => {
    expect(en.collabPanel.lockedNotice).toBeTruthy();
    expect(Object.keys(en.noticeSlot.kind).sort()).toEqual(Object.keys(ja.noticeSlot.kind).sort());
    expect(ja.noticeSlot.kind).toHaveProperty("collab");
  });

  // 統括レビュー 要修正 c: 帯は「1 か所で告げる」役なので、editLocked が止めて、画面から消える・黙って効かない操作をすべて言う。#774（裁定 A）で
  // 止めるのはホストの doc（AI と共有中のデッキ）だけになった: テンプレート〔マスターのメニュー〕・
  // スライドの追加〔便利スライドの生成〕・削除／複製／並べ替え・画像の貼り付け・移動・複数スライドの一括 AI 編集。
  // 閉じる・提案をまとめて採用・原稿入力は、押したときに理由が出る（文言は tests/collab-other-decks-774.test.tsx）。
  it("帯の文言は止まっているものをすべて言う（ja・en）", () => {
    for (const w of ["追加", "削除", "複製", "並べ替え", "画像の貼り付け・移動", "テンプレート", "一括", "共有を終了するまで"]) {
      expect(ja.collabPanel.lockedNotice, w).toContain(w);
    }
    for (const w of ["add", "delete", "duplicate", "reorder", "paste or move images", "template", "bulk", "Until you stop sharing"]) {
      expect(en.collabPanel.lockedNotice, w).toContain(w);
    }
  });
});

describe("#689 裁定 → #823: 呼び名は「接続の設定」、「接続できない場合」の中身は 接続を確認 → 詳細 → 停止 の順", () => {
  it("見出しに「初回だけ」を付けない（中に日々の設定も入っているため）", () => {
    expect(ja.collabPanel.setupSummary).toBe("接続の設定");
    expect(en.collabPanel.setupSummary).toBe("Connection setup");
  });

  it("開いたときの並び", () => {
    const html = renderToStaticMarkup(<CollabSetup connected locked={false} showMcpb={false} grants={[]} onRevoke={noop} onStop={noop} />);
    const order = [ja.collabPanel.doctorButton, ja.connectTargets.detailsSummary, ja.connectTargets.stopHost].map((s) => html.indexOf(s));
    expect(order.every((i) => i >= 0), String(order)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // #823: 手で貼る文字列・HTTP 直結・許可の一覧は「詳細」の中（既定では描かない）
    expect(html).not.toContain(STDIO_SNIPPET);
    expect(html).not.toContain(ja.collabPanel.advancedHttpSummary);
    expect(html).not.toContain(ja.collabPanel.grantsSummary.replace("{{count}}", "0"));
  });
});

// ── 5. 統括レビュー 要修正 a: useCollab を動かし、App と同じ配線で ✨ AI を開いたまま描く。
const lists = { changes: [], memos: [], error: null } as unknown as AiHostLists;
const selected = new Set([0]);
function Harness() {
  const c = useCollab({ applyDeck: noop, masters: [], getMasterBytes: async () => new Uint8Array() });
  return (
    <AiHub open onClose={noop} onConnected={noop} collab={c} follow={{ enabled: true, setEnabled: noop }} pendingApprovals={c.approvals?.pending.length ?? 0}
      hostDocId={undefined} sharing={noSharing} hasDeck activeSlide={0} selected={selected} lists={lists} onJump={noop} inApp={null}>{null}</AiHub>
  );
}

describe("#689 要修正 a: 停止・error・起動直後につなぐ窓が開かない（ちらつかない）", () => {
  const stored: StoredGrant = { name: "Claude Desktop", version: "1.0", clientId: "cid-0123", secret: "s" };
  let root: Root | null = null;
  let release: (g: StoredGrant[]) => void = noop;
  // 開いたことが一度でもあれば記録する（ちらつきも「開いた」として捕まえる）。
  let everOpened = false;
  let observer: MutationObserver | null = null;
  const isOpen = () => document.querySelector("[data-testid=connect-drawer]") !== null;
  const press = (el: HTMLElement) => act(async () => { el.click(); });
  const item = (label: string) => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((x) => x.textContent === label)!;
  const openMore = () => press(document.querySelector<HTMLElement>("[data-testid=collab-more]")!);
  const flush = () => act(async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); });
  const statusText = () => document.querySelector("[data-testid=collab-status]")?.textContent ?? "";

  async function mount(node: ReactElement) {
    const host = document.createElement("div");
    document.body.appendChild(host);
    observer = new MutationObserver(() => { if (isOpen()) everOpened = true; });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true });
    root = createRoot(host);
    await act(async () => root!.render(node));
    if (isOpen()) everOpened = true;
  }

  beforeEach(() => {
    localStorage.clear();
    everOpened = false;
    h.tauri = true;
    h.hostGrants = [];
    h.targets = [];
    h.keychain = new Promise((r) => { release = r; });
  });
  afterEach(async () => {
    observer?.disconnect();
    if (root) await act(async () => root!.unmount());
    root = null;
    document.body.innerHTML = "";
    h.tauri = false;
  });

  it("起動直後（許可をまだ読んでいない）→ 開かない → 許可が届いても畳んだまま", async () => {
    await mount(<Harness />);
    await flush();
    expect(statusText()).toContain(ja.collabPanel.waitingForAi); // host は起動し、最初のスナップショット（grants []）も届いた
    expect(isOpen()).toBe(false);
    release([stored]);
    await flush();
    expect(statusText()).toContain("Claude Desktop");
    expect(isOpen()).toBe(false);
    expect(everOpened).toBe(false);
  });

  it("許可あり・協働中 → 停止（idle）→ 畳んだまま", async () => {
    release([stored]);
    await mount(<Harness />);
    await flush();
    await act(async () => h.chan!.onAiActive());
    await flush();
    expect(statusText()).toContain(ja.collabPanel.statusCollaborating);
    await openMore();
    await press(item(ja.collabPanel.stopButton));
    await flush();
    expect(statusText()).toContain(ja.collabPanel.statusDisconnected);
    expect(isOpen()).toBe(false);
    expect(everOpened).toBe(false);
  });

  it("許可あり → host の error → 畳んだまま", async () => {
    release([stored]);
    await mount(<Harness />);
    await flush();
    await act(async () => h.proj!.onStatus("error", "boom"));
    await flush();
    expect(statusText()).toContain(ja.collabPanel.statusError);
    expect(isOpen()).toBe(false);
    expect(everOpened).toBe(false);
  });

  it("つないでも、AI が呼び始めても、どのタブもホストの資料を勝手に取り込まない（#1009・#1034）", async () => {
    release([stored]);
    await mount(<Harness />);
    await flush();
    await act(async () => h.chan!.onAiActive());
    await flush();
    expect(h.targets).toEqual([null]);
  });

  it("本当に初回（許可 0 を読み終えた・協働なし）→ 開く", async () => {
    await mount(<Harness />);
    await flush();
    expect(isOpen()).toBe(false); // 読み終えるまでは決めない
    release([]);
    await flush();
    expect(isOpen()).toBe(true);
    expect(document.body.textContent).toContain(ja.connectTargets.title);
    expect(document.querySelector("[data-testid=ai-hub]")).toBeNull(); // 列は同時に出ない
  });

  it("#952 つないだ後: 「…」→ 接続の設定 でつなぐ窓が開き、閉じると列に戻る", async () => {
    release([stored]);
    await mount(<Harness />);
    await flush();
    await openMore();
    await press(item(ja.collabPanel.setupSummary));
    await flush();
    expect(isOpen()).toBe(true);
    await press(document.querySelector<HTMLElement>("[data-testid=connect-help]")!);
    expect(document.body.textContent).toContain(ja.collabPanel.doctorButton);
    await press([...document.querySelectorAll<HTMLElement>("[data-testid=connect-drawer] button")].find((b) => b.textContent === ja.connectTargets.back)!);
    await flush();
    expect(isOpen()).toBe(false);
    expect(statusText()).toContain("Claude Desktop");
  });
});
