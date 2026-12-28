/**
 * tool-profiles.ts — ADR-0037 D2 (#465): プロファイル別「登録」の唯一の表。
 *
 * ツールは全プロファイルで存在し続け（削除しない — ADR-0008 フロア）、ここは「どのプロファイルの
 * tools/list に出すか」だけを決める。散在する per-tool の if を第 2 の真実にしない（R8）ため、
 * server.ts の全登録はこの表を参照するゲート（gatedToolRegistrar）を通る。表に無い名前の登録は
 * throw（never-silent）— 新ツールは必ずこの表への追記を強制され、スナップショットテスト
 * （tests/mcp-tool-profiles.test.ts）が増減を ratchet する。
 *
 * プロファイルの軸は既存の HostContext マーカーそのまま（新しい状態は持ち込まない）:
 *  - solo       … stdio 単独（host.solo）。GUI が一切繋がらず、doc は常に 1 つ。
 *  - collab-gui … 協働ホストへの GUI ロール接続（sharedOnly:false）。
 *  - collab-ai  … 協働ホストへの AI クライアント接続（sharedOnly:true）。
 *  - collab-ai-modern … 同じ AI の MCP 新版（2026-07-28）の口（host.stateless）。接続ごとの状態を持てないので、
 *    接続ごとの active doc を持たない（ADR-0038 D1 / ADR-0045 D2・#907）。select_document は 2025 系の AI にも出さない
 *    （ADR-0047: 1 本の接続を共有する会話どうしで取り違える）ので、AI の 2 つの口のツールは同じ。
 *  - collab-gui-modern … GUI の新版の口（`/gui`・#909）。同じ理由で collab-gui から select_document だけを抜く。
 *
 * solo から隠すもの（collab 専用）とその理由:
 *  - list/select_document … 多 doc 切替系。solo は soleDocId() で常に一意解決される。
 *    close_document は #728（ADR-0040 D2）で solo にも出す: solo の deck を閉じる（空の doc 1 つに戻る）と、
 *    アダプタが GUI の協働ホストへ乗り換えられる。
 *  - register_templates … GUI webview が master レジストリを push する口。solo には GUI が
 *    存在せず host.templates も配線されない＝常に template-registry-unavailable で死にツール。
 * augment_template / adjust_template は PR #606 D3 で一時 solo 限定だったが、#616 でテンプレ差し替えを
 * GUI へ同期する経路（deckChanged{templateChanged} → GUI が save_project からテンプレを pull）ができたので全プロファイル。
 *  - undo/redo は隠さない: solo でもサーバ側履歴は実動する（tests/mcp-server.test.ts の
 *    solo undo→redo round-trip が実測）。Issue #465 の基準「迷ったら見せる側へ倒す」。
 */
import type { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { fail, withNote, type ToolResult } from "./tool-result";
import { shownSchema } from "./tool-schema";

export type McpProfile = "solo" | "collab-gui" | "collab-gui-modern" | "collab-ai" | "collab-ai-modern";

/** HostContext の既存マーカーからプロファイルを 1 箇所で導出（solo マーカーが最優先）。 */
export function profileOf(host: { solo?: boolean; sharedOnly: boolean; stateless?: boolean }): McpProfile {
  if (host.solo) return "solo";
  if (host.sharedOnly) return host.stateless ? "collab-ai-modern" : "collab-ai";
  return host.stateless ? "collab-gui-modern" : "collab-gui";
}

const ALL: readonly McpProfile[] = ["solo", "collab-gui", "collab-gui-modern", "collab-ai", "collab-ai-modern"];
const COLLAB: readonly McpProfile[] = ["collab-gui", "collab-gui-modern", "collab-ai", "collab-ai-modern"];
const GUI: readonly McpProfile[] = ["collab-gui", "collab-gui-modern"];

/** ツール名 → 登録先プロファイル。server.ts の登録順と同じ並びで列挙する。 */
export const TOOL_PROFILES: Record<string, readonly McpProfile[]> = {
  // 入口
  open_project: ALL,
  new_project: ALL,
  // read
  get_deck: ALL,
  get_deck_markdown: ALL,
  get_slide_markdown: ALL,
  get_slide: ALL,
  get_deck_issues: ALL,
  get_template_capabilities: ALL,
  get_project_info: ALL,
  get_slide_fix_request: ALL,
  get_slide_image: ALL,
  get_slide_html: ALL,
  get_deck_image: ALL, // #522: 全枚コンタクトシート（ホット往復 29→1・ADR-0037 D3）
  get_deck_html: ALL,
  get_image_grid: ALL, // #858: 画像に 10% 目盛り（赤丸・赤枠のだいたいの点を読む）
  snap_mark: ALL, // #858: だいたいの点 → 部品にぴったりの mark 行
  // 契約・ガイド
  get_authoring_guide: ALL,
  set_review_rules: ALL, // #247: レビュー規則の on/off（診断の見え方の設定・全プロファイル）
  get_diagram_types: ALL,
  get_diagram_guide: ALL,
  get_slide_pattern: ALL, // 経営報告のページの型（一覧 → 1 枚分の Markdown）
  // テンプレ調達
  create_template: ALL,
  get_template_spec_guide: ALL,
  // コールド統合（ADR-0037 D2 / #464）
  bootstrap: ALL,
  // 著作・レバー
  set_slide_markdown: ALL,
  set_deck_markdown: ALL,
  split_overflowing_slides: ALL,
  convert_bullets_to_table: ALL,
  set_slide_diagram: ALL,
  apply_design_intent: ALL,
  // 構造
  insert_slide: ALL,
  delete_slide: ALL,
  move_slide: ALL,
  duplicate_slide: ALL,
  // 出口
  validate_deck: ALL,
  save_project: ALL,
  export_pptx: ALL,
  export_pdf: ALL,
  export_png: ALL,
  // 多 doc ライフサイクル（collab 専用 — solo は常に 1 doc）
  list_documents: COLLAB,
  // 接続ごとの active doc — 新版の口には出さない（ADR-0045 D2）。AI には出さない: 1 本の接続を複数の会話が共有すると取り違える（ADR-0047）
  select_document: ["collab-gui"],
  // #728（ADR-0040 D2）: solo でも deck を閉じられる — 閉じれば GUI の協働ホストへ乗り換えられる（未保存は force）
  close_document: ALL,
  // サーバ側 undo/redo（solo でも実動 — ヘッダ注記の実測参照）
  undo: ALL,
  redo: ALL,
  // テンプレ選択（solo は組み込みプリセット/--root fallback で成立 — #298/#332）
  list_templates: ALL,
  use_template: ALL,
  // GUI 専用（webview → host の push 口）
  register_templates: GUI,
  // GUI 専用: AI クライアントの承認と seed の受け渡し（#727・ADR-0040 D1/D3。approval-tools.ts）
  list_client_approvals: GUI,
  decide_client_approval: GUI,
  load_client_grants: GUI,
  revoke_client_approval: GUI,
  report_seed: GUI,
  // #1008 段階 2（ADR-0047 D2/D5）: 資料ごとの許可。AI は頼むだけ、答える・共有コードを作る・取り消す・終えるのは利用者（sharing-tools.ts）
  request_document: ["collab-ai", "collab-ai-modern"],
  decide_document_request: GUI,
  create_share_code: GUI,
  revoke_document_permission: GUI,
  end_document_sharing: GUI,
  // #847（ADR-0042 D3）: GUI が選択を報告し（GUI 専用）、AI が読む（協働のみ — solo には GUI が無い）
  report_focus: GUI,
  get_user_focus: COLLAB,
  add_request_memo: GUI, // #862 (ADR-0042 D3): 依頼メモは利用者の言葉 — 付ける・消すのは GUI だけ
  remove_request_memo: GUI,
  list_request_memos: COLLAB,
  resolve_request_memo: COLLAB, // AI は完了にできるが本文は変えられない
  list_ai_changes: GUI, // ADR-0042 D4: AI の変更の一覧と 1 件ずつの取り消しは利用者の採否 — GUI だけ
  get_ai_change: GUI,
  revert_ai_change: GUI,
  // テンプレ派生（#568 段 3 / #570 段 3）— doc のテンプレを派生に差し替える。collab では GUI へ同期する（#616）。
  augment_template: ALL,
  adjust_template: ALL,
};

/** 表引き。未知の名前は never-silent に throw — 表への追記を強制する。 */
export function isToolVisible(name: string, profile: McpProfile): boolean {
  const profiles = TOOL_PROFILES[name];
  if (!profiles) throw new Error(`TOOL_PROFILES に未登録のツール: ${name}（src/mcp/tool-profiles.ts の表に追記すること）`);
  return profiles.includes(profile);
}

/** AI アプリの確認画面のための目安（MCP の tool annotations・ADR-0047 D9 段階 3）。守りそのものではない（守りは許可と slide-views.ts）。
 *  READS＝何も変えない（ファイルにも書かない）。ADDS＝足すだけで、今あるものを書き換えない・消さない。どちらでもないツールには
 *  付けない＝MCP の既定（書き換え・削除がありうる）のまま。 */
const READS = new Set([
  "get_deck", "get_deck_markdown", "get_slide_markdown", "get_slide", "get_deck_issues", "get_template_capabilities", "get_project_info", "get_slide_fix_request",
  "get_slide_image", "get_slide_html", "get_deck_image", "get_deck_html", "get_image_grid", "snap_mark", "get_authoring_guide", "get_diagram_types", "get_diagram_guide", "get_slide_pattern",
  "get_template_spec_guide", "bootstrap", "validate_deck", "list_documents", "list_templates", "get_user_focus", "list_request_memos",
]);
const ADDS = new Set(["open_project", "new_project", "use_template", "insert_slide", "duplicate_slide", "request_document"]);
export const annotationsOf = (name: string): { readOnlyHint: true } | { destructiveHint: false } | undefined =>
  READS.has(name) ? { readOnlyHint: true } : ADDS.has(name) ? { destructiveHint: false } : undefined;

/** 登録される handler を包む任意のフック（#512 計測）。全ツールが通るこのゲートが唯一の差し込み点。 */
export type HandlerWrap = (name: string, profile: McpProfile, cfg: { inputSchema?: unknown }, cb: never) => unknown;

type Handler = (...a: unknown[]) => Promise<ToolResult> | ToolResult;

/** #727 (ADR-0040 D3): the ONE call gate — every tool of a connection whose host sets `admitCall` (collab AI)
 *  passes it before running. A refusal (authorization-* / host-not-ready) is the normal {ok:false,code}
 *  envelope; a returned note rides the result. The handler's last argument is the SDK's `extra`. */
function gateCall(admitCall: (extra: unknown) => Promise<string | undefined>, cb: Handler): Handler {
  return async (...a: unknown[]) => {
    let note: string | undefined;
    try {
      note = await admitCall(a[a.length - 1]);
    } catch (e) {
      return fail(e);
    }
    const r = await cb(...a);
    return note ? withNote(r, note) : r;
  };
}

/** server.registerTool と同型のゲート: 表でこのプロファイルに出すと決めたツールだけ登録する。
 *  server.ts は全登録をこれ経由にする（call site に per-tool の if を書かない — R8）。
 *  `wrap` 省略時（計測 OFF）は handler をそのまま登録する。`host.admitCall` があれば（協働 AI・#727）呼び出しの
 *  承認ゲートを一番外側に巻く（承認の判定はこの 1 か所 — R8）。 */
export function gatedToolRegistrar(
  server: McpServer,
  host: { solo?: boolean; sharedOnly: boolean; stateless?: boolean; admitCall?: (extra: unknown) => Promise<string | undefined> },
  wrap?: HandlerWrap,
): McpServer["registerTool"] {
  const profile = profileOf(host);
  const register = server.registerTool.bind(server) as (name: string, cfg: unknown, cb: unknown) => unknown;
  return ((name: string, cfg: { inputSchema?: unknown }, cb: never) => {
    if (!isToolVisible(name, profile)) return undefined;
    const inner = (wrap ? wrap(name, profile, cfg, cb) : cb) as Handler;
    // The GUI asks nobody and reads the schema as a program; an AI gets the hints and the short schema (tool-schema.ts).
    const annotations = annotationsOf(name);
    const shown = GUI.includes(profile)
      ? cfg
      : { ...cfg, ...(cfg.inputSchema ? { inputSchema: shownSchema(cfg.inputSchema as z.ZodRawShape) } : {}), ...(annotations ? { annotations } : {}) };
    return register(name, shown, host.admitCall ? gateCall(host.admitCall, inner) : inner);
  }) as McpServer["registerTool"];
}
