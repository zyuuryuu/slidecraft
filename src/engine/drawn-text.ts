/**
 * drawn-text.ts — 枠に描く文字（段落と、題名の大きさ）を決める、ただ 1 つの場所（純粋ロジック R2）。
 *
 * 書き出し（placeholder-filler）とプレビュー（SlidePreview）が同じ結果を描く（R8）。社外のテンプレートでは、題名を枠に
 * 収めるだけで段落はそのまま返す。SlideCraft のテンプレート（左右の内側の余白が 0 の枠 = flush）では、語の途中や
 * 1 文字だけで折れる文に改行を入れる（phrase-break）。本文の行の数は、枠に
 * 余りがあるときに、段落ごとに 1 行だけ増やしてよい。題名は、枠に入る行数まで使う。
 */
import { insetHeightIn } from "./text-insets";
import type { Paragraph, PlaceholderContent, SlideIR } from "./slide-schema";
import type { PlaceholderInfo } from "./template-loader";
import { fitTitle, INSET_IN, LINE_HEIGHT, measureLines, slideRoleContent, titleFontPt } from "./title-fit";
import { bodyTextHeightPt, paragraphWidthIn, paragraphSizePt } from "./text-fit";
import { baseLineFactor } from "./list-indent";
import { phraseLines, splitsAuxiliary, withLineBreaks } from "./phrase-break";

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

/** 本文の 1 段落に入れる改行。行の幅は開くソフトで違い、見積もりできれいに折れても「6／割」と切れることがあるので、
 *  折れる段落にはいつも入れる。`spare`: 語の途中や「止まって／いる」で折らないために 1 行増やしてよいか。 */
function brokenBody(p: Paragraph, style: PlaceholderInfo["style"], spare: boolean): { paragraph: Paragraph; extra: number } {
  const text = textOf(p);
  const same = { paragraph: p, extra: 0 };
  const w = paragraphWidthIn(p, style);
  const pt = paragraphSizePt(p, style);
  if (!JAPANESE.test(text) || w <= 2 * INSET_IN) return same;
  const { lines } = measureLines([p], { w, h: 0 }, pt); // 高さの見積もりが数える行数（枠より 0.2in 狭く測る）
  if (lines < 2 || lines > MAX_BROKEN_LINES) return same;
  const at = (max: number, from?: number) => phraseLines(text, w * 72, pt, max, false, from);
  const kept = at(lines);
  const longer = spare && (!kept || splitsAuxiliary(kept)) ? at(lines + 1, kept && kept.length + 1) : undefined;
  const wrapped = longer && !splitsAuxiliary(longer) ? longer : kept;
  if (!wrapped || wrapped.length < 2) return same;
  return { paragraph: withLineBreaks(p, wrapped), extra: Math.max(0, wrapped.length - lines) };
}

/** 本文の段落。増やした行の分まで、枠に収まる。 */
function brokenBodies(paragraphs: readonly Paragraph[], style: PlaceholderInfo["style"]): Paragraph[] {
  let free = style.h * 72 - insetHeightIn(style) * 72 - bodyTextHeightPt(paragraphs, style);
  return paragraphs.map((p) => {
    const lineH = paragraphSizePt(p, style) * LINE_HEIGHT * baseLineFactor(style.levelSpacing);
    const { paragraph, extra } = brokenBody(p, style, free >= lineH);
    free -= extra * lineH;
    return paragraph;
  });
}

export function drawnText(slide: SlideIR, content: PlaceholderContent, ph: Pick<PlaceholderInfo, "style" | "flush">): DrawnText {
  const { paragraphs } = content;
  const titlePt = titleFontPt(slide, content, ph.style);
  if (!ph.flush || paragraphs.some((p) => textOf(p).includes("\n"))) return { paragraphs, titlePt };
  if (content !== slideRoleContent(slide, "title")) return { paragraphs: brokenBodies(paragraphs, ph.style), titlePt };
  const fit = fitTitle(paragraphs, ph.style);
  if (paragraphs.length !== 1 || !fit.fits || !JAPANESE.test(textOf(paragraphs[0])) || fit.lines < 1) return { paragraphs, titlePt };
  return brokenTitle(paragraphs[0], ph.style, fit.fontPt, fit.lines) ?? { paragraphs, titlePt };
}
