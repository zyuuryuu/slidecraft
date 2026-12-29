// @vitest-environment jsdom
/**
 * ux-budget.test.tsx — UX 予算（ADR-0039 G4-b・docs/design/ux-principles.md §3／§7）。#648 で 1 ファイルに集約。
 *
 * UX 予算＝研究で確かめられた法則（Hick・Cowan・段階的開示・認知負荷・シグニファイア・語の一致）から導いた
 * 数値の上限。機能を足すたびに画面が混むのを、レビューの好みでなく CI で止める。数値は ここ（BUDGET と
 * 凍結リスト）だけが持つ。機能テスト（どのボタンがどの順に出るか）は元のファイルに残す（R8: 同じ数値を
 * 2 か所で持たない）。
 *
 * ratchet 運用（tests/arch-conformance.test.ts・ADR-0031 と同じ）:
 *  - BUDGET の値と凍結リストは「今の値」。上げる・足す変更は原則 NG。上げるなら PR 本文に理由を書く
 *    （PR テンプレ「UX への影響」欄）。
 *  - 改善で値が下がったら、ここを下げ（凍結リストからは消し）、docs/shipped.md に 1 行書く。
 *  - 凍結リスト（FROZEN_*）は予算を超えている既存の箇所。目標は空。新しい違反は凍結リストに足さずに直す。
 *
 * メニューは jsdom に描き、入口を実際に押して開いた状態の document.body で数える（tests/ux-budget-dom.ts・#724）。
 * shadcn/ui（Base UI）のメニューは開いたときだけ Portal に描くので、全部「開」で描く方式（forceOpen・
 * react-dom/server）では数えられないため。PR-A（#734）では手製メニューで両方式の一致（R8）を確かめ、PR-B で
 * メニューが Portal になったのでその一致テストは外した（forceOpen は道具の自己検査 DeepMenu にだけ残る）。
 * 開いていない部品（バーのボタン・帯）は従来どおり react-dom/server で描く。メニューの中身を単体で描くとき
 * （MasterMenu・SettingsPanel）は DropdownMenu（Base UI の Menu.Root）で包む。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join, resolve, relative } from "path";
import { renderToStaticMarkup } from "react-dom/server";
import i18n from "../src/i18n"; // init side-effect → useTranslation interpolates (ja default)
import Toolbar from "../src/components/Toolbar";
import TemplateDialog from "../src/components/TemplateDialog";
import { MasterMenu } from "../src/components/MasterMenu";
import { NO_INPUTS } from "../src/components/adjust-inputs";
import NoticeSlot from "../src/components/NoticeSlot";
import type { IntakeResult } from "../src/components/IntakeSummaryBar";
import type { AdjustSession } from "../src/components/useTemplateAdjust";
import type { MasterEntry } from "../src/components/useMasterRegistry";
import { SettingsPanel } from "../src/components/SettingsMenu";
import { DropdownMenu } from "../src/components/ui/dropdown-menu";
import { i18nLeaks, menuDepth, groupItems, segmentRows, removeAt } from "./ux-budget-probes";
import { openDepth, openedGroups, openedSegments, openPaths, withMounted } from "./ux-budget-dom";
import DeepMenu from "./fixtures/ux-budget/DeepMenu";
import WideSegmentMenu from "./fixtures/ux-budget/WideSegmentMenu";
import AiHub from "../src/components/AiHub";
import type { AiHostLists } from "../src/components/useAiHostLists";
import type { useCollab } from "../src/components/useCollab";
import GenerateSlideMenu from "../src/components/GenerateSlideMenu";

/** 予算（上限）。§7 の初期値＝現在値。 */
const BUDGET = {
  /** Hick: 上部バーに常に見えるボタン（#614 で 12 → 7、#843 で 🎨 を 📁 ファイルに入れて 6）。 */
  topBarButtons: 6,
  /** 認知負荷: 本文を押し下げる帯の同時表示（#613）。 */
  noticeBands: 1,
  /** Cowan: マスターのメニューの区画（#612）。 */
  menuSections: 4,
  /** Miller: 1 区画の項目。 */
  itemsPerSection: 7,
  /** 段階的開示（Nielsen 2006）: 上部バー → ⚙ → 項目 の 2 段まで。 */
  menuDepth: 2,
  /** Hick: セグメント行 1 行の選択肢（#716。現在値＝HTML の遷移 4・配色 3・言語 2 の最大）。 */
  segmentOptions: 4,
  /** Hick: ✨ AI の顔ごとに押せるもの（#952。閉じる ×・「AI アプリなしで使用」を含む。入力欄・チェックも数える）。
   *  未接続＝つなぐ窓（#978）: 接続先 4・Claude のもう一方のアプリ（両方あるときだけ）・つなぐ・戻る・×・AI アプリなし。
   *  待機・作業後＝右の列: 依頼メモ 0 件・AI の変更 1 件のとき。connect は #978 で 7 → 9（承認済みの画面案の「戻る」と、
   *  以前はつなぐを押した後にだけ出していた Claude の切り替え。PC に入っているアプリが分かるようになったため）。 */
  aiPanel: { connect: 9, ready: 8, changes: 11 },
  /** シグニファイア: つなぐ窓で塗りのボタン（次に押すもの）。 */
  aiPanelFilled: 1,
} as const;
/** 予算を超えたセグメント行（自己検査と本番で同じ判定を使う）。 */
const overSegments = (rows: Array<{ label: string; options: number }>) => rows.filter((r) => r.options > BUDGET.segmentOptions);

// ── 凍結リスト（予算を超えている既存の箇所。目標は空）──────────────────────────────────
/** 深さ 3 のメニュー項目。#648 の実測で ファイル ▾ → 🌐 HTML ▸ → 遷移の種類 の 4 項目があった。#650 で空にした
 *  （遷移の選択をファイルのメニューの中の 1 行に置いた）。新たに足さない。 */
const FROZEN_DEEP_ITEMS: string[] = [];
/** i18n を通らない文言の、ファイルごとの現在数（main の実測）。#615 で 0 にする（形式名 PPTX・.scft 等を
 *  辞書に入れるか許可リストにするかも #615 で決める）。許可リスト（I18N_ALLOWED）は空から始める。 */
const FROZEN_I18N_LEAKS: Record<string, number> = {
  "App.tsx": 1,
  "components/AiSettingsPopover.tsx": 3,
  "components/CollabDiagnostics.tsx": 1,
  "components/CollabPanel.tsx": 1, // #689: "handshake:" を辞書へ（2 → 1）
  "components/DiagramEditor.tsx": 6,
  "components/DiagramSvgOverlay.tsx": 1,
  "components/DocTabs.tsx": 1,
  "components/InitializeModal.tsx": 1,
  "components/LayoutEditor.tsx": 1,
  "components/LlmAssist.tsx": 25,
  "components/ResizableSplit.tsx": 1,
  "components/ReviewBar.tsx": 1,
  "components/slide-form/ImageSection.tsx": 3, // #989 段 1: SlideEditor の分割（6 → 3 + 1）
  "components/slide-form/PlaceholderField.tsx": 1,
  "components/StatusBar.tsx": 9,
  "components/TemplateCreator.tsx": 2,
  "components/Toolbar.tsx": 8,
};
/** やむを得ず直書きを認める文言（"ファイル:文言"）。足すなら PR 本文に理由。 */
const I18N_ALLOWED = new Set<string>([]);

// ── 描画の準備 ──────────────────────────────────────────────────────────────────
const force = vi.hoisted(() => ({ open: false }));
vi.mock("react", async (importOriginal) => {
  const R = await importOriginal<typeof import("react")>();
  const useState = ((init: unknown) => R.useState(force.open && init === false ? true : init)) as typeof R.useState;
  return { ...R, default: { ...R, useState }, useState };
});
// つなぐ窓（#978）: Claude Code と Claude Desktop の両方がある PC（押せるものが一番多い）。
vi.mock("../src/ipc/ai-apps", async (orig) => ({
  ...(await orig<object>()),
  lookupAiApps: async () => ({
    kind: "resolved",
    plans: (["claudeCode", "claudeDesktop", "copilot", "vscode", "cursor"] as const)
      .map((app) => ({ app, found: true, registered: "no", restart: false, bundled: false, action: { kind: "file", path: "/x", entry: {} } })),
  }),
}));
const withAllOpen = <T,>(fn: () => T): T => {
  force.open = true;
  try { return fn(); } finally { force.open = false; }
};

const noop = () => {};
const t = (key: string) => i18n.t(key);
const SRC = resolve(__dirname, "../src");
const masters: MasterEntry[] = [
  { id: "builtin-gijutsu", name: "技術報告 スタンダード水色", builtin: true },
  { id: "m1", name: "会社", builtin: false },
];

// useTheme reads <html data-theme> (jsdom has the element; main.tsx sets the attribute in the app).
beforeAll(() => {
  document.documentElement.setAttribute("data-theme", "dark");
});
afterAll(() => {
  void i18n.changeLanguage("ja");
});

/** The top bar exactly as App wires it (every optional entry present → the worst case). */
const topBarEl = () => (
    <Toolbar
      onSave={noop}
      onGenerate={noop}
      onExportHtml={noop} onExportPdf={noop} onExportPng={noop}
      onSaveProject={noop}
      onOpenProject={noop}
      onAiAssist={noop}
      generating={false}
      hasSpec
      onUndo={noop}
      onRedo={noop}
      canUndo
      canRedo
      onHelp={noop}
      onDraft={noop}
      template={{ name: "技術報告 スタンダード水色", onOpen: noop }}
    />
);
const topBar = () => renderToStaticMarkup(topBarEl());
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());

const walk = (dir: string, ext: RegExp, out: string[] = []): string[] => {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, ext, out);
    else if (ext.test(n)) out.push(p);
  }
  return out;
};
const relSrc = (f: string) => relative(SRC, f).replace(/\\/g, "/");

// ── 道具の自己検査（意図的に違反した fixture で、数える道具が違反を見落とさないことを確かめる）──
describe("道具の自己検査（fixture）", () => {
  it("i18nLeaks: 直書きの文言・title/aria-label/placeholder を拾い、コメント・t()・記号だけのラベルは拾わない", () => {
    const src = readFileSync(resolve(__dirname, "fixtures/ux-budget/LeakyLabels.tsx"), "utf8");
    expect(i18nLeaks(src).map((l) => `${l.kind}:${l.text}`)).toEqual([
      "title:Leaky title",
      "text:保存する",
      "placeholder:Loading…",
      "text:Ready",
      "aria-label:items",
    ]);
  });

  it("menuDepth: バー → メニュー → サブメニュー → 項目 を 3 段と数え、ボタンの無い位置決めの箱は数えない", () => {
    expect(menuDepth(withAllOpen(() => renderToStaticMarkup(<DeepMenu />)))).toEqual({ depth: 3, deepest: ["Deep item"] });
  });

  it("openDepth: 入口を押して開く方式でも 3 段と数える（Portal に描かれても document.body から拾う）", async () => {
    expect(await openDepth(<DeepMenu />)).toEqual({ depth: 3, deepest: ["Deep item"] });
  });

  it("groupItems: 区画ごとに、ボタンを含む直下の要素を数える（見出し・区切り線は数えない・一覧は 1 項目）", () => {
    const html =
      '<div role="group" aria-label="A"><div class="h-px"></div><div>見出し</div><div><button>1</button><button>2</button></div>' +
      '<button>3</button><img src="x"/></div><div role="group" aria-label="B"><div>見出し</div></div>';
    expect(groupItems(html)).toEqual([{ label: "A", items: 2 }, { label: "B", items: 0 }]);
  });

  it("groupItems: セグメント行（aria-pressed のボタンだけを並べた role=group）は区画でなく 1 項目（#674・§3）", () => {
    const seg = (n: number) =>
      `<div role="group" aria-label="seg">${Array.from({ length: n }, (_, i) => `<button aria-pressed="${i === 0}">${i}</button>`).join("")}</div>`;
    const html =
      `<div role="group" aria-label="A"><button>1</button><div><span>遷移</span>${seg(4)}</div>${seg(3)}<button>2</button></div>` +
      // 押し状態を持たないボタンが混じる group は、セグメント行でなく区画のまま数える。
      `<div role="group" aria-label="B"><button aria-pressed="true">x</button><button>y</button></div>` +
      // 区画の外に単独で置かれたセグメント行も区画ではない。
      seg(2);
    expect(groupItems(html)).toEqual([{ label: "A", items: 4 }, { label: "B", items: 2 }]);
  });

  it("segmentRows: セグメント行ごとに選択肢を数え、区画・押し状態の無いボタンが混じる group は数えない（#716）", () => {
    const seg = (label: string, n: number) =>
      `<div role="group" aria-label="${label}">${Array.from({ length: n }, (_, i) => `<button aria-pressed="${i === 0}">${i}</button>`).join("")}</div>`;
    const html =
      `<div role="group" aria-label="A"><button>1</button><div><span>遷移</span>${seg("s4", 4)}</div>${seg("s3", 3)}</div>` +
      `<div role="group" aria-label="B"><button aria-pressed="true">x</button><button>y</button></div>` +
      seg("s2", 2);
    expect(segmentRows(html)).toEqual([{ label: "s4", options: 4 }, { label: "s3", options: 3 }, { label: "s2", options: 2 }]);
  });

  it("openedSegments: 選択肢を 1 つ足したセグメント行（5＝予算 4＋1）をメニューを開いて拾い、予算超過と判定する（#716）", async () => {
    expect(overSegments(await openedSegments(<WideSegmentMenu />))).toEqual([{ label: "wide", options: 5 }]);
  });

  it("removeAt: 位置が -1（見つからない）なら配列を変えない・0 以上ならその 1 要素だけ除く（#716）", () => {
    const a = ["x", "y", "z"];
    removeAt(a, a.indexOf("missing"));
    expect(a).toEqual(["x", "y", "z"]);
    removeAt(a, 1);
    expect(a).toEqual(["x", "z"]);
  });
});

// ── 予算 ────────────────────────────────────────────────────────────────────────
describe("UX 予算（ADR-0039）", () => {
  it(`Hick: 上部バーに常に見えるボタンは ${BUDGET.topBarButtons} 個以下`, () => {
    expect(buttons(topBar()).length).toBeLessThanOrEqual(BUDGET.topBarButtons);
  });

  it(`認知負荷: 本文を押し下げる帯は、通知が何通り重なっても ${BUDGET.noticeBands} 本以下`, () => {
    const result: IntakeResult = { mode: "import", name: "会社.pptx", summary: { status: "ok", layoutCount: 13, findings: [] }, ts: 1 };
    const session = {
      sourceName: "会社",
      slots: { major: { latin: "Arial", ea: "", jpan: "" }, minor: { latin: "Arial", ea: "", jpan: "" } },
    } as unknown as AdjustSession;
    // #727: 接続の許可待ち（件数）と、許可の保存失敗（同じ approval の帯）も、帯 1 本の予算に入る。
    const approvals = [null, { count: 2 }, { count: 0, unsaved: true, onDismissUnsaved: noop }] as const;
    // #689: 協働中に止まっているものの 1 行（collab）も、帯 1 本の予算に入る。
    for (const approval of approvals) for (const collab of [false, true]) for (const adjusting of [false, true]) for (const intake of [false, true]) for (const update of [false, true]) {
      const html = renderToStaticMarkup(
        <NoticeSlot
          approval={approval}
          collabLock={collab ? { onEnd: noop } : null}
          update={update ? { latestVersion: "9.9.9", onDismiss: noop } : null}
          intake={{ busy: null, result: intake ? result : null, onDismiss: noop }}
          adjust={adjusting ? { session, busy: false, inputs: NO_INPUTS, onInputs: noop, onPreview: noop, onApply: noop, onCancel: noop } : null}
        />,
      );
      // 帯の根は role="status"（更新通知・取り込み結果）か role="region"（テンプレ調整）。
      const bands = (html.match(/role="(status|region)"/g) ?? []).length;
      const axes = `approval=${JSON.stringify(approval)} collab=${collab} adjusting=${adjusting} intake=${intake} update=${update}`;
      expect(bands, axes).toBeLessThanOrEqual(BUDGET.noticeBands);
      if (approval) expect(html, axes).toContain('data-notice="approval"'); // the axis is really drawn, not skipped
      if (collab && !approval) expect(html, axes).toContain('data-notice="collab"'); // collab is drawn when approval does not take the slot
    }
  });

  it(`Cowan/Miller: マスターのメニューは ${BUDGET.menuSections} 区画以下・1 区画 ${BUDGET.itemsPerSection} 項目以下`, () => {
    const html = renderToStaticMarkup(
      <DropdownMenu>
        <MasterMenu masters={masters} activeId="builtin-gijutsu" onSelect={noop} onImport={noop} onRemake={noop}
          onAdjust={noop} augment={{ plan: null, onAugment: noop }} onShowInfo={noop} onCreate={noop} onRemove={noop} />
      </DropdownMenu>,
    );
    const groups = groupItems(html);
    expect(groups.length).toBeGreaterThan(0); // 数え漏れの防止（区画を 1 つも拾えなければ道具が壊れている）
    expect(groups.length).toBeLessThanOrEqual(BUDGET.menuSections);
    for (const g of groups) expect(g.items, g.label).toBeLessThanOrEqual(BUDGET.itemsPerSection);
  });

  it("テンプレートのダイアログ（#843）は、メニューと同じ区画を同じ数え方で持つ（予算はメニューと同じ）", async () => {
    const all = { masters, activeId: "builtin-gijutsu", onSelect: noop, onImport: noop, onRemake: noop, onAdjust: noop, onShowInfo: noop, onCreate: noop, onRemove: noop };
    const inMenu = groupItems(renderToStaticMarkup(<DropdownMenu><MasterMenu {...all} augment={{ plan: null, onAugment: noop }} /></DropdownMenu>));
    const inDialog = await withMounted(<TemplateDialog open onClose={noop} template={null} onAugment={noop} {...all} />, (body) => groupItems(body.innerHTML));
    expect(inDialog.length).toBeGreaterThan(0);
    expect(inDialog).toEqual(inMenu);
  });

  it(`Cowan/Miller: ファイルと ⚙ のメニューも ${BUDGET.menuSections} 区画以下・1 区画 ${BUDGET.itemsPerSection} 項目以下（#674）`, async () => {
    // 入口を 1 つずつ開いた上部バー＝ファイル ▾ と ⚙ のメニューの中身。セグメント行（HTML の遷移・
    // 言語・配色）は 1 項目で、区画としては現れない（§3）。区画名の一覧を固定するのは数え漏れの防止。
    const files = [t("toolbar.projectSection"), t("masterPicker.dialogTitle"), t("toolbar.exportSection")];
    const settings = [t("settings.displaySection"), t("settings.helpSection")];
    const groups = await openedGroups(topBarEl());
    expect(groups.map((g) => g.label)).toEqual([...files, ...settings]);
    expect(files.length).toBeLessThanOrEqual(BUDGET.menuSections);
    expect(settings.length).toBeLessThanOrEqual(BUDGET.menuSections);
    for (const g of groups) expect(g.items, g.label).toBeLessThanOrEqual(BUDGET.itemsPerSection);
    // ⚙ の中身を単独で描いても同じ区画になる（SettingsMenu の開閉に依らない）。
    expect(groupItems(renderToStaticMarkup(<DropdownMenu><SettingsPanel onHelp={noop} /></DropdownMenu>)).map((g) => g.label))
      .toEqual(settings);
  });

  it(`Hick: セグメント行 1 行の選択肢は ${BUDGET.segmentOptions} 個以下（#716）`, async () => {
    // ファイル ▾（HTML の遷移）・⚙（言語・配色）・📑 便利スライド（モード）を開いた状態で数える。行の一覧を
    // 固定するのは数え漏れの防止（拾えなければ道具が壊れている）。
    const rows = [...(await openedSegments(topBarEl())), ...(await openedSegments(
      <GenerateSlideMenu hasActiveSlide onInsert={noop} onRegenerateActive={noop} />,
    ))];
    expect(rows.map((r) => r.label)).toEqual([
      t("toolbar.transitionGroup"), t("lang.aria"), t("themeToggle.groupLabel"), t("generateSlide.modeLabel"),
    ]);
    expect(overSegments(rows)).toEqual([]);
  });

  it(`段階的開示: メニューのネストは ${BUDGET.menuDepth} 段まで（凍結リストの項目を除く）`, async () => {
    // 入口を押して開いた＝ファイル・⚙ のメニューが実際に出ている（数え漏れの防止）。
    const opened = (await openPaths(topBarEl())).filter((p) => p.path.length === 1);
    expect(opened.map((p) => p.path[0])).toEqual(["📁 ファイル▾", "⚙"]);
    expect(opened[0].html).toContain("📊 PPTX");
    expect(opened[0].html).toContain('data-testid="file-template"');
    expect(opened[1].html).toContain("ヘルプ（ドキュメント）");
    const r = await openDepth(topBarEl());
    const tooDeep = (budget: number) => (r.depth > budget ? r.deepest : []);
    expect(tooDeep(BUDGET.menuDepth)).toEqual(FROZEN_DEEP_ITEMS);
    expect(tooDeep(BUDGET.menuDepth + 1)).toEqual([]);
  });

  describe("Hick: ✨ AI パネルの 3 つの顔（#952）", () => {
    const hub = (connected: boolean, changed: boolean) => {
      const collab = {
        available: true, status: "connected", aiActive: connected, grantsRead: true, start: noop, stop: noop, revoke: noop,
        grants: connected ? [{ key: "k", name: "Claude Code", version: "1", fingerprint: "f", kind: "adapter" }] : [],
        approvals: { sharing: { documents: [{ docId: "d", reserved: 0, permissions: [{ id: "p", app: "k", name: "Claude Code", version: "1", docId: "d", issuedAt: 0, lastUsedAt: 0, label: "Claude Code", twoUsers: false }] }], requests: [] } },
      } as unknown as ReturnType<typeof useCollab>;
      const change = { changeId: "c", batchId: "b", tool: "x", kind: "edit", at: "2026-12-25T00:00:00Z", slides: [{ index: 0, title: "a" }], status: "applied", canRevert: true };
      const lists = { changes: changed ? [change] : [], memos: [], error: null } as unknown as AiHostLists;
      return withMounted(
        <AiHub open onClose={noop} onConnected={noop} collab={collab} follow={{ enabled: true, setEnabled: noop }} pendingApprovals={0} hostDocId={connected ? "d" : undefined}
          sharing={{ activeId: "t", canShare: true, share: async () => undefined, titleOf: () => "" }} hasDeck activeSlide={0} selected={new Set([0])} lists={lists} onJump={noop} inApp={null}>{null}</AiHub>,
        (body) => ({
          face: body.querySelector("[data-face]")?.getAttribute("data-face"),
          pressable: [...body.querySelectorAll<HTMLElement>("[data-face] :is(button, input, select, textarea, a[href])")]
            .map((x) => ({ label: x.textContent || x.getAttribute("placeholder") || x.tagName, className: x.className })),
        }),
      );
    };

    it.each([["connect", false, false], ["ready", true, false], ["changes", true, true]] as const)("%s: 押せるものは予算以下", async (face, connected, changed) => {
      const r = await hub(connected, changed);
      expect(r.face).toBe(face);
      expect(r.pressable.length).toBeGreaterThan(0); // 数え漏れの防止
      expect(r.pressable.length, r.pressable.map((x) => x.label).join(" | ")).toBeLessThanOrEqual(BUDGET.aiPanel[face]);
    });

    it("未接続: 塗りのボタンは主ボタン 1 つだけ", async () => {
      const filled = (await hub(false, false)).pressable.filter((x) => /(^| )bg-accent( |$)/.test(x.className));
      expect(filled.length).toBeLessThanOrEqual(BUDGET.aiPanelFilled);
      expect(filled.map((x) => x.label)).toEqual(["Claude Code の設定に追加"]);
    });
  });

  describe("シグニファイア: 記号 → 意味の 1 対 1（#614）", () => {
    // ✨ の使用箇所の許可リスト。AI の機能（AI ドック・✨修正・AI で生成・テンプレ作成の AI 欄）だけ。
    // ここに足す変更は「その機能は AI か」をレビューで問う（AI でない機能に ✨ を戻さない）。
    // ADR-0042 D2: AI ドックの見出しの ✨ は AiPanel.tsx から AiHub.tsx（1 枚の ✨ AI パネル）へ移った（AiPanel はその中の「AI アプリなしで使用」）。
    const ALLOWED_SRC = new Set(["components/AiHub.tsx"]);
    const ALLOWED_KEYS = new Set([
      "initModal.generateAi",
      "llmAssist.title",
      "reviewBar.aiFix",
      "templateCreator.aiIntro",
      "templateCreator.aiProposeTitleNotReady",
      "toolbar.aiCollabLabel",
      "toolbar.aiLabel",
    ]);
    // A comment line (// …, * …, /* …, {/* …) documents ✨, it does not render it.
    const isComment = (line: string) => /^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line) || /^\s*[^"'`]*\/\/.*✨/.test(line);

    it("src の画面コードで ✨ を描くのは許可リストのファイルだけ", () => {
      const hits: string[] = [];
      for (const f of walk(SRC, /\.(ts|tsx)$/)) {
        const rel = relSrc(f);
        readFileSync(f, "utf8").split("\n").forEach((line, i) => {
          if (line.includes("✨") && !isComment(line) && !ALLOWED_SRC.has(rel)) hits.push(`${rel}:${i + 1}`);
        });
      }
      expect(hits).toEqual([]);
    });

    it("辞書（ja / en）で ✨ を含むのは AI の機能のキーだけ", () => {
      for (const lang of ["ja", "en"]) {
        const dict = JSON.parse(readFileSync(join(SRC, `i18n/locales/${lang}.json`), "utf8"));
        const found: string[] = [];
        const visit = (o: unknown, path: string[]) => {
          if (typeof o === "string") { if (o.includes("✨")) found.push(path.join(".")); return; }
          if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) visit(v, [...path, k]);
        };
        visit(dict, []);
        expect(found.filter((k) => !ALLOWED_KEYS.has(k))).toEqual([]);
      }
    });

    it("＋ は追加だけ: マスターのメニューで ＋ が付くのは「テンプレを作成」だけ", () => {
      const b = buttons(
        renderToStaticMarkup(
          <DropdownMenu>
            <MasterMenu masters={masters} activeId="builtin-gijutsu" onSelect={noop} onImport={noop} onRemake={noop} onCreate={noop} />
          </DropdownMenu>,
        ),
      );
      expect(b.filter((x) => x.startsWith("＋")).map((x) => x.includes("テンプレートを作成"))).toEqual([true]);
    });
  });

  it("語の一致: i18n を通らない文言は、ファイルごとの凍結数を超えない（新しいファイルは 0）", () => {
    const now: Record<string, number> = {};
    for (const f of walk(SRC, /\.tsx$/)) {
      const rel = relSrc(f);
      const leaks = i18nLeaks(readFileSync(f, "utf8"), f).filter((l) => !I18N_ALLOWED.has(`${rel}:${l.text}`));
      if (leaks.length) now[rel] = leaks.length;
    }
    const over = Object.entries(now)
      .filter(([rel, n]) => n > (FROZEN_I18N_LEAKS[rel] ?? 0))
      .map(([rel, n]) => `${rel}: ${n} > ${FROZEN_I18N_LEAKS[rel] ?? 0}`);
    expect(over).toEqual([]);
  });

  // 実ブラウザの寸法・色が要る項目（標的の大きさ・文字のコントラスト・代表タスクの KLM）は tests/e2e/ux-budget.spec.ts（#649）。
});
