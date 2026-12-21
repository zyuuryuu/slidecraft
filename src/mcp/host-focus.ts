/**
 * host-focus.ts — #847（ADR-0042 D3「選択の共有」）: GUI が見ている文書と選んでいるスライドを、協働ホストが
 * 接続をまたいで 1 つ持ち、AI 接続に見せる形へ変換する。PURE Node（transport・DOM なし）— host.ts が接続ごとの
 * HostContext に同じ store を配る（MemTemplateStore と同じ形）。
 *
 * 書くのは GUI 接続だけ（report_focus は collab-gui 専用・tool-profiles.ts）。AI が自分の都合で選択を書き換える
 * 口は作らない。AI 接続（sharedOnly）には、共有されていない文書の題名・docId・番号を出さない（private-by-default）。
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
export type NoFocusReason = "no-report" | "not-a-host-doc" | "doc-closed" | "private-doc";

export type FocusView =
  | { ok: true; focus: { docId: string; title: string; indices: number[]; primaryIndex: number | null; slideCount: number; updatedAt: string } }
  | { ok: true; focus: null; reason: NoFocusReason; hint: string };

const HINTS: Record<NoFocusReason, string> = {
  "no-report": "GUI から選択の報告がまだありません（GUI が開いていない、または協働につながっていません）。どのスライドか利用者に聞いてください。",
  "not-a-host-doc": "利用者は AI と共有していない手元のタブを見ています。対象の文書とスライドを利用者に聞いてください。",
  "doc-closed": "利用者が見ていた文書は閉じられました。list_documents で開いている文書を確かめてください。",
  "private-doc": "利用者は AI に共有していない文書を見ています。対象を利用者に聞いてください。",
};

const none = (reason: NoFocusReason): FocusView => ({ ok: true, focus: null, reason, hint: HINTS[reason] });

/** 報告を AI に見せる形へ。indices はその時点の枚数で範囲外・負・重複を落として昇順に（嘘の番号を渡さない）。
 *  primaryIndex＝GUI が最初に挙げた有効な index（GUI はフォーカス中のスライドを先頭に送る）。 */
export function describeFocus(report: UserFocusReport | null, registry: DocRegistry, sharedOnly: boolean): FocusView {
  if (!report) return none("no-report");
  if (report.docId === null) return none("not-a-host-doc");
  if (!registry.has(report.docId)) return none("doc-closed");
  const entry = registry.get(report.docId);
  if (sharedOnly && !entry.shared) return none("private-doc");
  const slideCount = entry.session.deck?.slides.length ?? 0;
  const valid = report.indices.filter((i) => Number.isInteger(i) && i >= 0 && i < slideCount);
  const indices = [...new Set(valid)].sort((a, b) => a - b);
  return {
    ok: true,
    focus: { docId: entry.docId, title: entry.title, indices, primaryIndex: valid[0] ?? null, slideCount, updatedAt: new Date(report.at).toISOString() },
  };
}

/** ADR-0038 D1 / #907: the "front doc" — the doc the human is looking at in the GUI, as the default for a call that
 *  omits `docId` on a stateless (MCP 2026-07-28) connection. The SAME visibility rule as get_user_focus (R8): a doc
 *  the caller may not see, a closed doc or a local tab is never the default (undefined → the usual sole-doc rule). */
export function frontDocOf(report: UserFocusReport | null, registry: DocRegistry, sharedOnly: boolean): string | undefined {
  const v = describeFocus(report, registry, sharedOnly);
  return v.focus ? v.focus.docId : undefined;
}
