/**
 * mcp-tool-profiles.test.ts — ADR-0037 D2 (#465): プロファイル別登録のスナップショット ratchet。
 *
 * solo（stdio 単独）・collab GUI・collab AI（sharedOnly）の 3 プロファイルそれぞれについて、
 * tools/list が返す登録ツール名の**全列挙**を期待値として固定する。意図しない増減（新ツールの
 * 無断追加・既存ツールの脱落・プロファイル漏れ）はここで赤になる。期待値を書き換える PR は
 * その理由を本文で宣言すること（ADR-0037: 温度分類と D3 適合の宣言）。
 *
 * 不変条件（Issue #465）:
 *  - collab（GUI/AI）の現状ツール集合は不変 — 変えるのは solo から collab 専用を隠すことだけ。
 *  - どのプロファイルでも既存ツールの入出力は不変（出す/出さないだけ）。I/O は既存テスト
 *    （mcp-server / host-server / mcp-bootstrap 等）が担保する。
 *  - undo/redo は solo でもサーバ側履歴が実動（mcp-server.test.ts の solo undo→redo round-trip）
 *    なので solo に残す（縮退しない側へ倒す — Issue の判断基準）。
 */
import { describe, it, expect } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/client";
import { createSession } from "../src/mcp/session";
import { buildServer } from "../src/mcp/server";
import { DocRegistry, MemTemplateStore, type HostContext } from "../src/mcp/host-core";
import { TOOL_PROFILES, isToolVisible, profileOf } from "../src/mcp/tool-profiles";

/** 全プロファイル共通の deck ツール（著作・read・レバー・出口・入口・undo/redo）— 45 本。
 *  #522 で get_deck_image / get_deck_html（deck 全枚のコンタクトシート＝ホット往復 29→1・ADR-0037 D3）を
 *  全プロファイルに追加（35→37）。#247 で set_review_rules（レビュー規則の on/off・診断の見え方の設定）を
 *  全プロファイルに追加（37→38）。#568 段 3 / #570 段 3 の augment_template / adjust_template は PR #606 D3 で
 *  一時 solo 専用だったが、#616 でテンプレ差し替えを GUI へ同期する経路ができたので全プロファイルへ（38→40）。
 *  #728（ADR-0040 D2）で close_document を solo にも出す（40→41）: 単独の deck を閉じてから GUI の協働ホストへ
 *  乗り換えられるように。新ツールは作らず、未保存なら force が要るという既存の規則をそのまま使う。
 *  #858 で get_image_grid / snap_mark（スクショの部品へ赤丸・赤枠を手書き座標なしで置く）を全プロファイルに追加（41→43）。
 *  export_pdf（PDF 書き出し・ADR-0041 D2「出口の強化」）を export_pptx と同じ全プロファイルに追加（43→44）。
 *  export_png（全スライドの PNG 書き出し・同じく「出口の強化」）を全プロファイルに追加（44→45）。 */
const SHARED_TOOLS = [
  "adjust_template",
  "apply_design_intent",
  "augment_template",
  "bootstrap",
  "close_document",
  "convert_bullets_to_table",
  "create_template",
  "delete_slide",
  "duplicate_slide",
  "export_pdf",
  "export_png",
  "export_pptx",
  "get_authoring_guide",
  "get_deck",
  "get_deck_html",
  "get_deck_image",
  "get_deck_issues",
  "get_deck_markdown",
  "get_diagram_guide",
  "get_diagram_types",
  "get_image_grid",
  "get_project_info",
  "get_slide",
  "get_slide_fix_request",
  "get_slide_html",
  "get_slide_image",
  "get_slide_markdown",
  "get_slide_pattern",
  "get_template_capabilities",
  "get_template_spec_guide",
  "insert_slide",
  "list_templates",
  "move_slide",
  "new_project",
  "open_project",
  "redo",
  "save_project",
  "set_deck_markdown",
  "set_review_rules",
  "set_slide_diagram",
  "set_slide_markdown",
  "snap_mark",
  "split_overflowing_slides",
  "undo",
  "use_template",
  "validate_deck",
];
/** collab 専用（doc 切替系）: solo（常に 1 doc・GUI が一切繋がらない）には見せない。
 *  close_document は #728 で全プロファイルへ移った（SHARED_TOOLS の注記を参照）。
 *  #847（ADR-0042 D3）: get_user_focus（利用者が GUI で選んでいる文書とスライド）を協働に追加。solo には GUI が無いので出さない。
 *  #862（ADR-0042 D3）: list/resolve_request_memo（利用者がスライドに付けた依頼メモを AI が読んで完了にする）を協働に追加。 */
const COLLAB_ONLY_TOOLS = ["list_documents", "get_user_focus", "list_request_memos", "resolve_request_memo"];
/** #1008 段階 2（ADR-0047 D2）: 利用者の資料を使う許可を AI が頼む口。GUI には要らない（答える側）。 */
const AI_ONLY_TOOLS = ["request_document"];
/** GUI 専用: webview が master レジストリを push する口。AI からも solo からも見えない。
 *  #727（ADR-0040 D1/D3）: AI クライアントの承認（一覧・回答・keychain の grant の受け渡し・取り消し）と
 *  deck の seed 状態の口を GUI 専用で追加（AI の tools/list は不変＝AI が自分を承認する経路を作らない）。
 *  #847: report_focus（GUI が選択を報告する口）を GUI 専用で追加（AI が選択を書き換える経路を作らない）。
 *  #862: add/remove_request_memo（メモは利用者の言葉 — 付ける・消すのは GUI だけ）を GUI 専用で追加。
 *  ADR-0042 D4: list/get/revert_ai_change（AI の変更の一覧と取り消しは利用者の採否）を GUI 専用で追加。 */
const GUI_ONLY_TOOLS = ["register_templates", "list_client_approvals", "decide_client_approval", "load_client_grants", "revoke_client_approval", "report_seed", "report_focus", "add_request_memo", "remove_request_memo", "list_ai_changes", "get_ai_change", "revert_ai_change", "decide_document_request", "create_share_code", "revoke_document_permission", "end_document_sharing"];

const sorted = (xs: string[]): string[] => [...xs].sort();

const EXPECTED = {
  solo: sorted(SHARED_TOOLS),
  /** select_document は「接続ごとの active doc」を持てる GUI の 2025 系の口だけ。AI には出さない（#1008・ADR-0047: 1 本の
   *  接続を複数の会話が共有すると取り違える）。新版（2026-07-28）の口は接続の状態を持てない（#907・#909）。 */
  "collab-gui": sorted([...SHARED_TOOLS, ...COLLAB_ONLY_TOOLS, "select_document", ...GUI_ONLY_TOOLS]),
  "collab-gui-modern": sorted([...SHARED_TOOLS, ...COLLAB_ONLY_TOOLS, ...GUI_ONLY_TOOLS]),
  "collab-ai": sorted([...SHARED_TOOLS, ...COLLAB_ONLY_TOOLS, ...AI_ONLY_TOOLS]),
  "collab-ai-modern": sorted([...SHARED_TOOLS, ...COLLAB_ONLY_TOOLS, ...AI_ONLY_TOOLS]),
} as const;

function collabHost(sharedOnly: boolean, stateless?: boolean): HostContext {
  return {
    registry: new DocRegistry(),
    active: () => undefined,
    setActive: () => {},
    sharedOnly,
    stateless,
    templates: new MemTemplateStore(),
  };
}

async function listToolNames(host?: HostContext): Promise<string[]> {
  const server = buildServer(createSession(null), host ? { host, registerResources: false } : {});
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await server.connect(serverT);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientT);
  return sorted((await client.listTools()).tools.map((t) => t.name));
}

describe("プロファイル別登録のスナップショット（ADR-0037 D2 / #465 受け入れ基準）", () => {
  it("solo（stdio 単独）: collab 専用（doc 切替 2 本＋GUI 専用）が隠れ、残り全部が出る（close_document は #728 で solo にも出る）", async () => {
    expect(await listToolNames()).toEqual(EXPECTED.solo);
  });

  it("collab GUI: 従来どおり全ツール（collab 集合は不変）", async () => {
    expect(await listToolNames(collabHost(false))).toEqual(EXPECTED["collab-gui"]);
  });

  it("collab AI（sharedOnly）: GUI 専用と select_document が隠れ、request_document が出る", async () => {
    expect(await listToolNames(collabHost(true))).toEqual(EXPECTED["collab-ai"]);
  });

  it("collab AI の新版の口（stateless）: 2025 系の AI と同じ集合（ADR-0047）", async () => {
    expect(await listToolNames(collabHost(true, true))).toEqual(EXPECTED["collab-ai-modern"]);
  });

  it("GUI の新版の口（stateless）: collab GUI から select_document だけが抜ける（#909）", async () => {
    expect(await listToolNames(collabHost(false, true))).toEqual(EXPECTED["collab-gui-modern"]);
  });

  it("solo にも undo/redo は残る（サーバ側履歴が solo で実動 — mcp-server.test.ts round-trip が実測）", async () => {
    const names = await listToolNames();
    expect(names).toContain("undo");
    expect(names).toContain("redo");
  });
});

describe("tool-profiles の表はツール面と 1:1（R8: 表を第 2 の真実にしない）", () => {
  it("表のキー集合 == 全プロファイルの登録ツール名の和集合（stale な表エントリも漏れも赤）", async () => {
    const union = new Set([...EXPECTED.solo, ...EXPECTED["collab-gui"], ...EXPECTED["collab-ai"]]);
    expect(sorted(Object.keys(TOOL_PROFILES))).toEqual(sorted([...union]));
  });

  it("表に無いツール名は登録時に throw（never-silent — 新ツールは表への追加を強制される）", () => {
    expect(() => isToolVisible("no_such_tool", "solo")).toThrow(/no_such_tool/);
  });

  it("profileOf: solo マーカー優先 → sharedOnly で AI/GUI を割る", () => {
    expect(profileOf({ solo: true, sharedOnly: false })).toBe("solo");
    expect(profileOf({ sharedOnly: true })).toBe("collab-ai");
    expect(profileOf({ sharedOnly: false })).toBe("collab-gui");
    expect(profileOf({ sharedOnly: true, stateless: true })).toBe("collab-ai-modern");
    expect(profileOf({ sharedOnly: false, stateless: true })).toBe("collab-gui-modern");
  });
});
