/**
 * drawn-text.ts — 枠に描く文字（段落と、題名の大きさ）を決める、ただ 1 つの場所（純粋ロジック R2）。
 *
 * 書き出し（placeholder-filler）とプレビュー（SlidePreview）が同じ結果を描く（R8）。社外のテンプレートでは、題名を枠に
 * 収めるだけで段落はそのまま返す。SlideCraft のテンプレート（左右の内側の余白が 0 の枠 = flush）では、語の途中や
 * 1 文字だけで折れる文に改行を入れる（phrase-break）。本文の行の数は、枠の
 * 高さの見積もり（text-fit）より増やさない。題名は、枠に入る行数まで使う。
 */
import type { Paragraph, PlaceholderContent, SlideIR } from "./slide-schema";
import type { PlaceholderInfo } from "./template-loader";
import { wrapToWidth } from "./draw-target";
import { fitTitle, INSET_IN, LINE_HEIGHT, measureLines, slideRoleContent, titleFontPt } from "./title-fit";
import { paragraphWidthIn, paragraphSizePt } from "./text-fit";
import { breaksBadly, phraseLines, withLineBreaks } from "./phrase-break";

export interface DrawnText {
  paragraphs: Paragraph[];
  /** 題名をテンプレートの大きさより縮めて描くときの pt。 */
  titlePt?: number;
}

/** 題名を文節で折るために縮めてよい下限（テンプレートの大きさとの比）。 */
const TITLE_BREAK_SCALE = 0.85;
/** これより長い本文は、改行を入れず開くソフトに任せる（あとで直すときに改行が邪魔になる）。 */
const MAX_BROKEN_LINES = 3;

const textOf = (p: Paragraph) => p.segments.map((s) => s.text).join("");
const JAPANESE = /[ぁ-ヺ一-鿿]/;

function brokenTitle(p: Paragraph, style: PlaceholderInfo["style"], fitPt: number, lines: number): DrawnText | undefined {
  const text = textOf(p);
  const drawn = (wrapped: string[] | undefined, pt: number): DrawnText | undefined =>
    wrapped && { paragraphs: [wrapped.length > 1 ? withLineBreaks(p, wrapped) : p], ...(pt < style.fontSize ? { titlePt: pt } : {}) };
  for (let pt = fitPt; pt >= style.fontSize * TITLE_BREAK_SCALE; pt--) {
    const found = drawn(phraseLines(text, style.w * 72, pt, lines, true), pt);
    if (found) return found;
  }
  // 同じ行数では語の途中で折れる長い題名は、枠に入る行数まで増やす（左の帯は 6 行入る）。
  const room = Math.floor(((style.h - 2 * INSET_IN) * 72) / (fitPt * LINE_HEIGHT) + 1e-6);
  return room > lines ? drawn(phraseLines(text, style.w * 72, fitPt, room, true), fitPt) : undefined;
}

function brokenBody(p: Paragraph, style: PlaceholderInfo["style"]): Paragraph {
  const text = textOf(p);
  const w = paragraphWidthIn(p, style);
  const pt = paragraphSizePt(p, style);
  if (!JAPANESE.test(text) || w <= 2 * INSET_IN) return p;
  const { lines } = measureLines([p], { w, h: 0 }, pt); // 高さの見積もりが数える行数（枠より 0.2in 狭く測る）
  if (lines < 2 || lines > MAX_BROKEN_LINES) return p;
  // 行の幅は開くソフトで違うので、枠の幅いっぱいでも、少し狭くても、きれいに折れるときだけ任せる。
  if (![w, w - INSET_IN, w - 2 * INSET_IN].some((in_) => breaksBadly(text, wrapToWidth(text, in_ * 72, pt, {})))) return p;
  const wrapped = phraseLines(text, w * 72, pt, lines, false);
  return wrapped && wrapped.length > 1 ? withLineBreaks(p, wrapped) : p;
}

export function drawnText(slide: SlideIR, content: PlaceholderContent, ph: Pick<PlaceholderInfo, "style" | "flush">): DrawnText {
  const { paragraphs } = content;
  const titlePt = titleFontPt(slide, content, ph.style);
  if (!ph.flush || paragraphs.some((p) => textOf(p).includes("\n"))) return { paragraphs, titlePt };
  if (content !== slideRoleContent(slide, "title")) return { paragraphs: paragraphs.map((p) => brokenBody(p, ph.style)), titlePt };
  const fit = fitTitle(paragraphs, ph.style);
  if (paragraphs.length !== 1 || !fit.fits || !JAPANESE.test(textOf(paragraphs[0])) || fit.lines < 1) return { paragraphs, titlePt };
  return brokenTitle(paragraphs[0], ph.style, fit.fontPt, fit.lines) ?? { paragraphs, titlePt };
}
