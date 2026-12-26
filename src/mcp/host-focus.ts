/**
 * host-focus.ts — #847（ADR-0042 D3「選択の共有」）: GUI が見ている文書と選んでいるスライドを、協働ホストが
 * 接続をまたいで 1 つ持ち、AI 接続に見せる形へ変換する。PURE Node（transport・DOM なし）— host.ts が接続ごとの
 * HostContext に同じ store を配る（MemTemplateStore と同じ形）。
 *
 * 書くのは GUI 接続だけ（report_focus は collab-gui 専用・tool-profiles.ts）。AI が自分の都合で選択を書き換える
 * 口は作らない。AI には、許可された資料（docId で示したもの）を見ているときだけ選択を教える（ADR-0047 D2）。
 */
import type { DocRegistry } from "./host-core";

/** GUI が最後に報告した選択。docId:null＝GUI はホストの文書ではない（ローカルの）タブを見ている。 */
export interface UserFocusReport {
  docId: string | null;
  /** 0-based・GUI が送ったまま（検証と整列は describeFocus で行う＝その時点の枚数で判定する）。 */
  indices: number[];
  at: number;
}

/** 接続をまたいで 1 つ。最後の報告だけを持つ（履歴は持たない）。 */
export class FocusStore {
  private last: UserFocusReport | null = null;

  report(docId: string | null, indices: number[], now: number = Date.now()): void {
    this.last = { docId, indices: [...indices], at: now };
  }

  get(): UserFocusReport | null {
    return this.last;
  }
}

/** focus:null の理由。AI が次に何をすればよいかを hint で添える（never-silent）。 */
export type NoFocusReason = "no-report" | "not-a-host-doc" | "doc-closed" | "docid-needed" | "other-document";

export type FocusView =
  | { ok: true; focus: { docId: string; title: string; indices: number[]; primaryIndex: number | null; slideCount: number; updatedAt: string } }
  | { ok: true; focus: null; reason: NoFocusReason; hint: string };

const HINTS: Record<NoFocusReason, string> = {
  "no-report": "GUI から選択の報告がまだありません（GUI が開いていない、または協働につながっていません）。どのスライドか利用者に聞いてください。",
  "not-a-host-doc": "利用者は AI と共有していない手元のタブを見ています。対象の文書とスライドを利用者に聞いてください。",
  "doc-closed": "利用者が見ていた文書は閉じられました。list_documents で開いている文書を確かめてください。",
  "docid-needed": "docId を渡すと、その資料で利用者が選んでいるスライドを返します。まだ資料を渡されていなければ request_document で頼んでください。",
  "other-document": "利用者は今、この docId の資料を見ていません。どのスライドか利用者に聞いてください。",
};

const none = (reason: NoFocusReason): FocusView => ({ ok: true, focus: null, reason, hint: HINTS[reason] });

/** 報告を AI に見せる形へ。indices はその時点の枚数で範囲外・負・重複を落として昇順に（嘘の番号を渡さない）。
 *  primaryIndex＝GUI が最初に挙げた有効な index（GUI はフォーカス中のスライドを先頭に送る）。
 *  `ai`＝AI 接続の問い合わせ。docId（許可のハンドル）で示した資料を見ているときだけ答え、ほかの資料は存在も教えない。 */
export function describeFocus(report: UserFocusReport | null, registry: DocRegistry, ai?: { docId: string | undefined }): FocusView {
  if (ai && ai.docId === undefined) return none("docid-needed");
  const asked = ai?.docId === undefined ? undefined : registry.get(ai.docId); // 許可が無ければここで document-not-shared
  if (!report) return none("no-report");
  if (asked && (report.docId === null || registry.realDocId(asked.docId) !== report.docId)) return none("other-document");
  if (report.docId === null) return none("not-a-host-doc");
  if (!asked && !registry.has(report.docId)) return none("doc-closed");
  const entry = asked ?? registry.get(report.docId);
  const slideCount = entry.session.deck?.slides.length ?? 0;
  const valid = report.indices.filter((i) => Number.isInteger(i) && i >= 0 && i < slideCount);
  const indices = [...new Set(valid)].sort((a, b) => a - b);
  return {
    ok: true,
    focus: { docId: entry.docId, title: entry.title, indices, primaryIndex: valid[0] ?? null, slideCount, updatedAt: new Date(report.at).toISOString() },
  };
}

/** ADR-0038 D1 / #907: the "front doc" — the doc the human is looking at in the GUI, as the default for a call that
 *  omits `docId` (the GUI's own calls only — an AI always names its document, ADR-0047 D2). The SAME rule as
 *  get_user_focus (R8): a closed doc or a local tab is never the default (undefined → the usual sole-doc rule). */
export function frontDocOf(report: UserFocusReport | null, registry: DocRegistry): string | undefined {
  const v = describeFocus(report, registry);
  return v.focus ? v.focus.docId : undefined;
}
