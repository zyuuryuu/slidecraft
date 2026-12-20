/**
 * host-memos.ts — #862（ADR-0042 D3「依頼メモ」）: 利用者がスライドに付ける AI 宛てのメモ（例「ここを図にしたい」）を、
 * 協働ホストが接続をまたいで 1 つ持つ。PURE Node（transport・DOM なし）— host.ts が接続ごとの HostContext に
 * 同じ store を配る（FocusStore・MemTemplateStore と同じ形）。
 *
 * 位置の保ち方（Issue #862 の案 A）: スライドに永続 id を振らない（DeckIR の型は変えない＝R4 不要）。代わりに
 * 文書ごとに「前回写したときのスライド配列」を覚え、deck が変わるたびに sync で写し直す。
 *  1. 参照の一致 — 挿入・削除・移動・複製（engine/deck-structure）は生き残ったスライドの参照を保ち、undo/redo は
 *     過去の deck の参照に戻すので、ほとんどの変更はここで一意に決まる。
 *  2. 変更位置 — 1 枚の書き換え（set_slide_markdown 等）は枚数が同じで、その位置が changedIndices に入る → 位置を保つ。
 *  3. タイトル — 変更位置が分からない丸ごと置き換え（set_deck_markdown 等）だけ。同じ位置のタイトルが合えばそこ、
 *     合わなければタイトルが一意に合うスライド。決められなければ位置不明（slideIndex:null・元のタイトル付き）。
 * 変更位置が分かっているのに参照が消えた（＝そのスライドが削除された）メモは、同じタイトルの別スライドがあっても
 * 付け替えない（推測で別のスライドを指さない）。位置不明になったメモは、その後の変更で勝手に戻さない。
 *
 * 保存の範囲: 作業の状態としてホストの起動中だけ持つ（PPTX にも .scft にも出さない・Issue #862 の推奨）。
 */
import { randomUUID } from "crypto";
import type { SlideIR } from "../engine/slide-schema";
import { slideTitle } from "../engine/md-serializer";
import { GuardError } from "./guard-errors";

export interface RequestMemo {
  memoId: string;
  docId: string;
  /** 0-based。null＝位置不明（そのスライドが削除された、または丸ごと置き換えで決められなかった）。 */
  slideIndex: number | null;
  /** 指しているスライドの今のタイトル。位置不明のときは、最後に指していたスライドのタイトル（元のタイトル）。 */
  slideTitle: string;
  text: string;
  status: "open" | "resolved";
  createdAt: string;
  resolvedAt?: string;
  /** AI が完了にするとき添えた一言（何をしたか）。本文は書き換えない。 */
  resolution?: string;
}

export type ResolveResult = { ok: true; memo: RequestMemo } | { ok: false; reason: "memo-not-found" | "already-resolved" };

const titleOf = (s: SlideIR | undefined): string => (s ? slideTitle(s) ?? "" : "");

export class MemoStore {
  private memos = new Map<string, RequestMemo>(); // 追加順を保つ
  private snapshots = new Map<string, readonly SlideIR[]>(); // docId → 前回写したときの slides

  add(docId: string, slides: readonly SlideIR[], index: number, text: string, now: number = Date.now()): RequestMemo {
    if (!Number.isInteger(index) || index < 0 || index >= slides.length) {
      throw new GuardError(`index が範囲外です（0..${slides.length - 1}）: ${index}`, "index-out-of-range");
    }
    const body = text.trim();
    if (!body) throw new GuardError("メモの本文が空です。", "invalid-argument");
    this.sync(docId, slides); // 付ける前の変更を取りこぼさない（初回はここで基準を作る）
    const memo: RequestMemo = { memoId: randomUUID(), docId, slideIndex: index, slideTitle: titleOf(slides[index]), text: body, status: "open", createdAt: new Date(now).toISOString() };
    this.memos.set(memo.memoId, memo);
    return { ...memo };
  }

  remove(memoId: string): boolean {
    return this.memos.delete(memoId);
  }

  resolve(memoId: string, resolution: string | undefined, now: number = Date.now()): ResolveResult {
    const m = this.memos.get(memoId);
    if (!m) return { ok: false, reason: "memo-not-found" };
    if (m.status === "resolved") return { ok: false, reason: "already-resolved" };
    m.status = "resolved";
    m.resolvedAt = new Date(now).toISOString();
    const note = resolution?.trim();
    if (note) m.resolution = note;
    return { ok: true, memo: { ...m } };
  }

  get(memoId: string): RequestMemo | undefined {
    const m = this.memos.get(memoId);
    return m ? { ...m } : undefined;
  }

  /** docId を渡せばその文書だけ。追加順。 */
  list(docId?: string): RequestMemo[] {
    return [...this.memos.values()].filter((m) => docId === undefined || m.docId === docId).map((m) => ({ ...m }));
  }

  dropDoc(docId: string): void {
    for (const [id, m] of this.memos) if (m.docId === docId) this.memos.delete(id);
    this.snapshots.delete(docId);
  }

  /** deck が変わった後に呼ぶ（host.ts の onMutated）。changedIndices は host-core.changedIndicesOf の結果
   *  （undefined＝変更位置が不明）。同じ slides で何度呼んでも結果は変わらない。 */
  sync(docId: string, slides: readonly SlideIR[], changedIndices?: number[]): void {
    const old = this.snapshots.get(docId);
    this.snapshots.set(docId, slides);
    if (!old || old === slides) return;
    for (const m of this.memos.values()) {
      if (m.docId !== docId || m.slideIndex === null) continue;
      const next = remapIndex(m.slideIndex, m.slideTitle, old, slides, changedIndices);
      m.slideIndex = next;
      if (next !== null) m.slideTitle = titleOf(slides[next]);
    }
  }
}

function remapIndex(i: number, title: string, old: readonly SlideIR[], now: readonly SlideIR[], changed: number[] | undefined): number | null {
  const ref = old[i];
  const j = ref ? now.indexOf(ref) : -1;
  if (j >= 0) return j; // 1. 参照の一致
  if (changed) {
    // 2. 変更位置が既知: 同じ枚数でこの位置が書き換わった → 位置を保つ。それ以外（削除など）→ 位置不明。
    return old.length === now.length && changed.includes(i) ? i : null;
  }
  // 3. 丸ごと置き換え: 同じ位置のタイトル → 一意なタイトル → 位置不明。
  if (!title) return null;
  if (titleOf(now[i]) === title) return i;
  const hits = now.flatMap((s, k) => (titleOf(s) === title ? [k] : []));
  return hits.length === 1 ? hits[0] : null;
}
