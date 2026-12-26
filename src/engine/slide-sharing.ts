/**
 * slide-sharing.ts — 中身が同じスライドに前の deck の参照を戻す（構造の共有を保つ）。Pure (R2)。
 *
 * deck を書き換える処理の多くは deck 全体を zod で検証し、その出力（深い複製）を新しい deck にする。そのままだと
 * 書き換えていないスライドまで参照が変わり、「同じスライド」を参照で追う仕組み（依頼メモ #862・AI の変更一覧
 * ADR-0042 D4・undo 履歴の共有）が、別のスライドの編集で見失う。確定のたびにここを通して、中身の同じスライドへ
 * 前の参照を戻す。中身は一切変えない（戻すのは sameContent が真のときだけ）。
 *
 * 1 つの前の参照は 1 枚にしか使わない（複製したスライドは元と同じ中身でも別の参照のまま）。
 */
import type { DeckIR, SlideIR } from "./slide-schema";

/** 構造の等しさ。キーの順序と、値が undefined のキーの有無は区別しない（zod の出力と元の object の差を吸収）。 */
export function sameContent(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    if (a.length !== bb.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameContent(a[i], bb[i])) return false;
    return true;
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao).filter((k) => ao[k] !== undefined);
  const bk = Object.keys(bo).filter((k) => bo[k] !== undefined);
  if (ak.length !== bk.length) return false;
  for (const k of ak) if (!(k in bo) || !sameContent(ao[k], bo[k])) return false;
  return true;
}

/** 2 枚の中身が同じか。原稿の行番号は、前のスライドが増減するだけで変わる＝中身ではないので比べない。 */
export function sameSlide(a: SlideIR, b: SlideIR): boolean {
  return a === b || sameContent(withoutSourceLines(a), withoutSourceLines(b));
}
export const withoutSourceLines = (s: SlideIR): SlideIR => ({ ...s, sourceLineStart: undefined, sourceLineEnd: undefined });

/** next の各スライドについて、prev に中身の同じ未使用のスライドがあればその参照に置き換えた deck を返す。
 *  同じ位置を先に試し、無ければ他の位置を探す。置き換えが 1 つも無ければ next をそのまま返す。 */
export function reshareSlides(prev: DeckIR | null, next: DeckIR): DeckIR {
  if (!prev || prev === next) return next;
  const old = prev.slides;
  const used = new Set<SlideIR>();
  const oldSet = new Set(old);
  for (const s of next.slides) if (oldSet.has(s)) used.add(s); // すでに前の参照のもの（構造の操作の生き残り）
  let changed = false;
  const slides = next.slides.map((s, i) => {
    if (oldSet.has(s)) return s;
    const at = old[i];
    if (at && !used.has(at) && sameContent(at, s)) {
      used.add(at);
      changed = true;
      return at;
    }
    const hit = old.find((o) => !used.has(o) && sameContent(o, s));
    if (!hit) return s;
    used.add(hit);
    changed = true;
    return hit;
  });
  return changed ? { ...next, slides } : next;
}
