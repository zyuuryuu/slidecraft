/**
 * ai-hub-view.ts — ADR-0042 D2: ✨ AI パネル（AiHub.tsx・1 枚）の見せ方の純粋な部分。どの顔を出すか、AI の変更を
 * 作業ごとにまとめる、要約の文言キー、AI アプリでの頼み方、AI アプリに伝わっている選択。DOM なし（テストしやすく）。
 */

/** list_ai_changes の 1 行（src/mcp/host-changes.ts の ChangeView と同じ形）。 */
export interface HubChange {
  changeId: string;
  batchId: string;
  tool: string;
  kind: "edit" | "insert" | "delete" | "move" | "replace";
  at: string;
  slides: Array<{ index: number | null; title: string }>;
  status: "applied" | "reverted" | "changed-later";
  canRevert: boolean;
  /** 変えた AI（#1011）。 */
  by?: AiActor;
}

/** AI アプリの名前と、同じアプリの会話を見分ける番号（ホストが起動中に振る。src/mcp/host-changes.ts の ActorView）。 */
export interface AiActor {
  name: string;
  seq: number;
}

/** AI の名前の出し方: 同じアプリの会話が 2 つ以上並ぶときだけ番号を付ける（1 つなら番号は雑音）。 */
export function actorNames(all: readonly AiActor[]): (a: AiActor) => string {
  const seqs = new Map<string, Set<number>>();
  for (const a of all) seqs.set(a.name, (seqs.get(a.name) ?? new Set()).add(a.seq));
  return (a) => ((seqs.get(a.name)?.size ?? 0) > 1 ? `${a.name} #${a.seq}` : a.name);
}

/** list_request_memos の 1 行（src/mcp/host-memos.ts の RequestMemo ＋ docTitle）。 */
export interface HubMemo {
  memoId: string;
  slideIndex: number | null;
  slideTitle: string;
  text: string;
  status: "open" | "resolved";
  resolution?: string;
}

/** サムネイル一覧の印（#862）: スライドの index → 未完了の依頼メモの本文（付けた順）。位置不明のメモは指す先が無いので含めない。 */
export function memoBadges(memos: readonly HubMemo[]): Map<number, string[]> {
  const map = new Map<number, string[]>();
  for (const m of memos) {
    if (m.status !== "open" || m.slideIndex === null) continue;
    map.set(m.slideIndex, [...(map.get(m.slideIndex) ?? []), m.text]);
  }
  return map;
}

export type HubFace = "unavailable" | "connect" | "ready" | "changes";

/** 3 つの顔（＋ブラウザ版）: 未接続 → 接続先を選ぶ、接続済みで変更なし → 頼み方、AI の変更あり → 変更の一覧。 */
export function hubFace(s: { available: boolean; aiConnected: boolean; everAllowed: boolean; changes: readonly HubChange[] }): HubFace {
  if (!s.available) return "unavailable";
  if (s.changes.length > 0) return "changes";
  return s.aiConnected || s.everAllowed ? "ready" : "connect";
}

/**
 * ✨ AI を開いたとき、どの形で出すか（#978）:
 *  - drawer: つなぐ窓（右から・全高・背景をぼかす）。まだつないでいないとき、または「…」→ 接続の設定。
 *  - column: 右の細い列（ぼかさない）。つないだ後の、頼み方・変更の一覧・依頼メモ。
 *  - inApp: 下のパネル。「AI アプリなしで使う」。
 * 許可したクライアントを読み終えるまで（decided=false）はつなぐ窓を出さず、列に状態だけを出す（起動直後のちらつき防止・#689）。
 */
export type HubShape = "closed" | "drawer" | "column" | "inApp";

export function hubShape(s: { open: boolean; face: HubFace; decided: boolean; noAppOpen: boolean; setupOpen: boolean }): HubShape {
  if (!s.open) return "closed";
  if (s.noAppOpen) return "inApp";
  if (s.setupOpen) return "drawer";
  if (s.face === "ready" || s.face === "changes") return "column";
  return s.decided ? "drawer" : "column";
}

/** 今あらたに許可されたアプリの名前（つながった瞬間）。before=null は読み終える前なので「あらた」ではない。 */
export function newlyAllowed(before: ReadonlySet<string> | null, grants: ReadonlyArray<{ key: string; name: string }>): string | null {
  return before ? (grants.find((g) => !before.has(g.key))?.name ?? null) : null;
}

export interface ChangeBatch {
  batchId: string;
  startedAt: string;
  /** この作業をした AI（#1011）。 */
  by?: AiActor;
  changes: HubChange[];
  /** まだ効いている変更の数。 */
  applied: number;
  /** まとめて戻せるか: 効いている変更があり、後から変えられたものが無い。 */
  canRevertAll: boolean;
}

/** AI の 1 回の作業（batchId）ごとにまとめる。新しい作業が上、作業の中は起きた順。 */
export function groupChangeBatches(changes: readonly HubChange[]): ChangeBatch[] {
  const map = new Map<string, HubChange[]>();
  for (const c of changes) map.set(c.batchId, [...(map.get(c.batchId) ?? []), c]);
  return [...map.entries()]
    .map(([batchId, cs]) => {
      const applied = cs.filter((c) => c.status === "applied").length;
      const canRevertAll = applied > 0 && cs.every((c) => c.status !== "changed-later") && cs.filter((c) => c.status === "applied").every((c) => c.canRevert);
      return { batchId, startedAt: cs[0].at, by: cs[0].by, changes: cs, applied, canRevertAll };
    })
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0));
}

export function changeSummaryKey(c: HubChange): `aiHub.change.${HubChange["kind"]}` {
  return `aiHub.change.${c.kind}`;
}

/** AI アプリでの頼み方。prompt は MCP プロンプト名（src/mcp/prompts.ts）と同じ。 */
export function cannedAsks(): Array<{ prompt: "make_deck" | "fix_selected_slides" | "review_deck"; key: "aiHub.ask.makeDeck" | "aiHub.ask.fixSelected" | "aiHub.ask.reviewDeck" }> {
  return [
    { prompt: "make_deck", key: "aiHub.ask.makeDeck" },
    { prompt: "fix_selected_slides", key: "aiHub.ask.fixSelected" },
    { prompt: "review_deck", key: "aiHub.ask.reviewDeck" },
  ];
}

/** AI アプリに伝わっている選択（#847 の report_focus と同じ材料）。手元の資料は AI に伝わらない。
 *  collaborating（AI が動いている間）は、話しかけても開いている資料は共有されない — 利用者が共有を始める（#1012）。 */
export function focusLine(s: { hostDocId: string | undefined; activeSlide: number; selected: ReadonlySet<number>; collaborating?: boolean }): { key: "aiHub.focus.local" | "aiHub.focus.notShared" | "aiHub.focus.one" | "aiHub.focus.many"; num?: number; count?: number } {
  if (!s.hostDocId) return { key: s.collaborating ? "aiHub.focus.notShared" : "aiHub.focus.local" };
  const num = s.activeSlide + 1;
  return s.selected.size > 1 ? { key: "aiHub.focus.many", num, count: s.selected.size } : { key: "aiHub.focus.one", num };
}
