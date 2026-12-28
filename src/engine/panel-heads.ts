/**
 * panel-heads.ts — 並んだ箱（カード・手順・比較など）の見出しが 1 行に入らないときの大きさと高さ。純粋（R2）。
 *
 * 見出しの枠は 1 行分の高さなので、2 行に折れると下へはみ出し、本文との間が詰まる。次の順で直す。
 *  1. 長い題名が縮んだページでは、見出しも題名の大きさまでにする。
 *  2. 全部の見出しが 1 行に入るまで、並んだ見出しを同じ大きさに少しだけ縮める（MIN_SCALE まで）。入らなければ、文節で折って
 *     2 行、3 行に入る大きさを同じように探す。
 *  3. 折れるときは、枠を行の数だけ高くして、下の枠をどの箱でも同じだけ下げる。
 *
 * SlideCraft のテンプレート（左右の内側の余白が 0 の枠 = flush）だけ。書き出し・プレビュー・診断が同じ layout を読む（R8）。
 */
import type { Paragraph, SlideIR } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import { placedFigures } from "./figure-placement";
import { detectGroups } from "./group-layout";
import { placeAt } from "./body-split";
import { phraseLines } from "./phrase-break";
import { insetHeightIn } from "./text-insets";
import { LINE_HEIGHT, slideRoleContent } from "./title-fit";
import { drawnText } from "./drawn-text";
import { placeholderRole } from "./template-catalog";
import { boundParagraphs, type Layout } from "./panel-fit";

/** 見出しの行を減らすために縮めてよい下限（テンプレートの大きさとの比）。 */
const MIN_SCALE = 0.85;
const STEP_PT = 0.5;
const MAX_LINES = 3;

const textOf = (p: Paragraph) => p.segments.map((s) => s.text).join("").replace(/\n/g, "");

const wrappedLines = (text: string, w: number, pt: number) => phraseLines(text, w * 72, pt, MAX_LINES, false)?.length;

/** 並んだ箱の見出しが、文節で折って枠に入るか（診断が読む）。1 行分の枠は、見積もりが 1 行に少し足りなくても 1 行入る。 */
export function headFits(p: PlaceholderInfo, paragraphs: readonly Paragraph[]): boolean {
  const n = paragraphs.length === 1 && p.flush ? wrappedLines(textOf(paragraphs[0]), p.style.w, p.style.fontSize) : undefined;
  return n === 1 || (n !== undefined && (n * p.style.fontSize * LINE_HEIGHT) / 72 + insetHeightIn(p.style) <= p.style.h + 0.01);
}

/** ページの題名を描く大きさ。題名の無いスライドでは制限なし。 */
export function titlePtOf(slide: SlideIR, layout: Layout): number {
  const title = layout.placeholders.find((p) => placeholderRole(p) === "title");
  const content = slideRoleContent(slide, "title");
  return title && content ? drawnText(slide, content, title).titlePt ?? title.style.fontSize : Infinity;
}

/** 見出しの大きさと枠の高さを中身に合わせた layout。どの見出しもそのまま 1 行に入るときは同じ object。 */
export function fitHeads<L extends Layout>(slide: SlideIR, layout: L): L {
  if (placedFigures(slide).length > 0) return layout;
  const byIdx = new Map(layout.placeholders.map((p) => [p.idx, p] as const));
  const columns = (detectGroups({ ...(layout as Layout) } as LayoutInfo)?.groups ?? []).map((g) => g.map((s) => ({ role: s.role, ph: byIdx.get(s.phIdx)! })));
  const at = columns[0]?.findIndex((s) => s.role === "heading") ?? -1;
  if (at < 0 || at === columns[0].length - 1) return layout; // 見出しの下に本文の枠が無い
  const heads = columns.map((c) => c[at].ph);
  const base = heads[0].style.fontSize;
  if (heads.some((p) => !p.flush || p.badge || p.style.fontSize !== base)) return layout;
  const bound = boundParagraphs(slide, layout);
  const texts = heads.flatMap((p) => {
    const paragraphs = bound.get(p.idx) ?? [];
    return paragraphs.length === 1 ? [{ w: p.style.w, text: textOf(paragraphs[0]) }] : [];
  });
  const lines = (pt: number) => Math.max(1, ...texts.map(({ w, text }) => wrappedLines(text, w, pt) ?? Infinity));
  const body = columns[0].at(-1)!.ph.style.fontSize;
  const max = Math.min(base, Math.max(body, titlePtOf(slide, layout)));
  const min = Math.max(max * MIN_SCALE, body); // 見出しは本文より小さくしない
  if (max === base && lines(base) === 1) return layout;

  let pt = max;
  let rows = MAX_LINES;
  for (let n = 1; n <= MAX_LINES; n++) {
    let p = max;
    while (p - STEP_PT >= min && lines(p) > n) p -= STEP_PT;
    if (lines(p) <= n) { pt = p; rows = n; break; }
  }
  const need = rows === 1 ? 0 : (rows * pt * LINE_HEIGHT) / 72 + insetHeightIn(heads[0].style);
  const extra = Math.max(0, need - Math.min(...heads.map((p) => p.style.h)));
  const moved = new Map<string, PlaceholderInfo>();
  for (const c of columns) c.slice(at).forEach(({ ph: p }, i, all) => {
    const { x, y, w, h } = p.style;
    if (i > 0) return void moved.set(p.idx, placeAt(p, { x, y: y + extra, w, h: i === all.length - 1 ? h - extra : h }));
    const head = placeAt(p, { x, y, w, h: h + extra });
    moved.set(p.idx, pt < base ? { ...head, style: { ...head.style, fontSize: pt }, slideSized: true } : head);
  });
  return { ...layout, placeholders: layout.placeholders.map((p) => moved.get(p.idx) ?? p) };
}
