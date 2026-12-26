/**
 * slide-remap.ts — deck が変わった後も「同じスライド」を指し続けるための位置の写し直し（#862）。Pure (R2)。
 * 規則（参照の一致 → 変更位置 → タイトル → 位置不明）の説明は mcp/host-memos.ts の冒頭。
 *  - remapIndex: 協働ホストの依頼メモが使う（変更位置を知っている側）。
 *  - trackSlide: 画面側が使う（変更位置を知らず、deck が届くたびにスライドの参照が全部変わる側）。規則は remapIndex のまま（R8）。
 */
import type { DeckIR, SlideIR } from "./slide-schema";
import { slideTitle } from "./md-serializer";
import { reshareSlides, sameContent } from "./slide-sharing";

export const titleOf = (s: SlideIR | undefined): string => (s ? slideTitle(s) ?? "" : "");

export function remapIndex(i: number, title: string, old: readonly SlideIR[], now: readonly SlideIR[], changed: number[] | undefined): number | null {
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

/** 原稿の行番号は、前のスライドが増減するだけで変わる＝スライドの中身ではないので、比べる前に外す。 */
const withoutSourceLines = (d: DeckIR): DeckIR => ({ ...d, slides: d.slides.map((s) => ({ ...s, sourceLineStart: undefined, sourceLineEnd: undefined })) });

/** 2 つの deck の中身が同じか（原稿の行番号だけの違いは同じとみなす）。 */
export const sameDeckContent = (a: DeckIR, b: DeckIR): boolean => a === b || sameContent(withoutSourceLines(a), withoutSourceLines(b));

/** prev の index のスライドが next のどこにあるか。決められなければ null（推測で別のスライドを指さない）。 */
export function trackSlide(prev: DeckIR, next: DeckIR, index: number): number | null {
  const before = withoutSourceLines(prev);
  const old = before.slides;
  const now = reshareSlides(before, withoutSourceLines(next)).slides; // 中身の同じスライドに前の参照を戻してから比べる
  // 枚数が同じなら、前の参照が残っていない位置＝その場で書き換わったスライド。
  const kept = new Set(old);
  const changed = old.length === now.length ? now.flatMap((s, i) => (kept.has(s) ? [] : [i])) : undefined;
  return remapIndex(index, titleOf(old[index]), old, now, changed);
}
