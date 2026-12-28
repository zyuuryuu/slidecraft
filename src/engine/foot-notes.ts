/**
 * foot-notes.ts — 本文の終わりに書いた注記（「※ 単位は億円」「注）…」）を、出典と同じ欄に小さく置く。純粋（R2）。
 *
 * 注記は図や表の読み方の補足で、本文と同じ大きさで並べると本文に見え、表の横の幅まで取ってしまう。報告書の慣例
 * （注記、その下に出典）どおり、ページの下の出典の欄に入れる。
 *
 *  - 描くときだけの扱い。原稿・フォーム・読み戻しでは本文の行のまま残る（group-draw と同じ）。
 *  - 本文の終わりにまとまっている行だけを動かす。文の途中の「※」や、注記だけのスライドはそのまま。
 *  - レイアウトの選択・ページ分割・描画のすべてがこの関数を通す（R8）。
 */
import type { Paragraph, SlideIR } from "./slide-schema";
import { figureFields, slideFigures } from "./slide-figures";
import { isGroupedSlide, slideMarker } from "./slide-markers";

const NOTE_RE = /^\s*(?:※|[＊*]\s?\d|注\s?\d*\s?[)）:：]|[（(]注\s?\d*[)）])/;
const text = (p: Paragraph) => p.segments.map((s) => s.text).join("");
const blank = (p: Paragraph) => text(p).trim() === "";
/** 出典の行の前に付ける名前。出典の枠があるテンプレートでも無いテンプレートでも同じに書く（値が自分で名乗っていれば付けない）。 */
export const SOURCE_LABEL = "出典：";
const NAMED = /^\s*(?:出典|出所|資料|引用|参考|[（(]?注|※|(?:sources?|notes?|data|ref(?:erence)?s?)\b)/i;
const JAPANESE = /[ぁ-ヿ一-鿿]/;

/** `value` の前に付ける名前。日本語の無いスライドでは "Source: "、名乗っている値と空の値には付けない。 */
export function sourceLabelFor(value: string, slide: SlideIR): string {
  if (value.trim() === "" || NAMED.test(value)) return "";
  return slide.placeholders.some((p) => p.paragraphs.some((q) => JAPANESE.test(text(q)))) ? SOURCE_LABEL : "Source: ";
}

/** 出典の行に名前を付けたスライド（描くときだけ）。付けるものが無ければ同じ object。 */
export function withNamedSource(slide: SlideIR): SlideIR {
  const source = slide.placeholders.find((p) => p.idx === "source");
  const at = source?.paragraphs.findIndex((p) => !blank(p)) ?? -1;
  const label = source && at >= 0 ? sourceLabelFor(text(source.paragraphs[at]), slide) : "";
  if (!source || !label) return slide;
  const paragraphs = source.paragraphs.map((p, i) => (i === at ? { ...p, segments: [{ text: label }, ...p.segments] } : p));
  return { ...slide, placeholders: slide.placeholders.map((p) => (p === source ? { ...source, paragraphs } : p)) };
}

/** 注記の行か。 */
export const isFootNote = (p: Paragraph): boolean => !p.bullet && !p.heading && NOTE_RE.test(text(p));

/** 本文と、その終わりの注記に分ける。注記が無い・注記しか無いときは `notes` が空。 */
export function splitFootNotes(paragraphs: readonly Paragraph[]): { body: Paragraph[]; notes: Paragraph[] } {
  let start = paragraphs.length;
  while (start > 0 && (blank(paragraphs[start - 1]) || isFootNote(paragraphs[start - 1]))) start--;
  const notes = paragraphs.slice(start).filter((p) => !blank(p));
  if (notes.length === 0) return { body: [...paragraphs], notes };
  return { body: paragraphs.slice(0, start), notes };
}

/** 注記を出典の欄へ移したスライド。移すものが無ければ同じ object。 */
export function withFootNotes(slide: SlideIR): SlideIR {
  return movedNotes(withNamedSource(slide));
}

function movedNotes(slide: SlideIR): SlideIR {
  if (isGroupedSlide(slide) || slideMarker(slide) || slide.sectionBreak || slide.placeholders.some((p) => p.idx === "0")) return slide;
  const bodies = slide.placeholders.filter((p) => /^[1-9]$/.test(p.idx));
  const last = bodies.reduce<(typeof bodies)[number] | undefined>((a, b) => (!a || Number(b.idx) > Number(a.idx) ? b : a), undefined);
  if (!last) return slide;
  const { body, notes } = splitFootNotes(last.paragraphs);
  if (notes.length === 0) return slide;
  const empty = body.every(blank);
  if (empty && (bodies.length > 1 || slideFigures(slide).length === 0)) return slide;
  const source = slide.placeholders.find((p) => p.idx === "source");
  const cited = (source?.paragraphs ?? []).filter((p) => !blank(p));
  const kept = slide.placeholders.filter((p) => p !== source && !(empty && p === last)).map((p) => (p === last ? { ...p, paragraphs: body } : p));
  const moved = { ...slide, placeholders: [...kept, { idx: "source", paragraphs: [...notes, ...cited] }] };
  return empty ? withoutTextColumn(moved) : moved;
}

/** 文が注記だけだったページの図と表を、文の列が無いときの番号に詰める（空の列を残さない）。 */
function withoutTextColumn(slide: SlideIR): SlideIR {
  const shift = <T extends { placeholderIdx: string }>(f: T): T => ({ ...f, placeholderIdx: String(Math.max(1, (parseInt(f.placeholderIdx) || 1) - 1)) });
  return { ...slide, ...figureFields(slideFigures(slide).map(shift)) };
}
