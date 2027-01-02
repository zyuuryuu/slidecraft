/**
 * text-fit.ts — 本文が枠に収まるかの、ただ 1 つの見積もり（#954）。
 *
 * 溢れの診断（body-overflow / body-box-overflow）・頼まれたときの分割（distill）・AI へ渡す容量が同じ関数を読む。
 * 別々に数えると「分割しても消えない警告」や「警告の出ないはみ出し」になる（R8）。
 *
 * 折り返しは title-fit.measureLines（全角 1em・半角 約 0.55em）、字下げと段落の間隔は list-indent
 * （プレビューと PPTX が描くのと同じ値）。行の高さは PowerPoint の実測どおり 1.2em、
 * 枠の内側の余白はテンプレートの値（text-insets）。placeholderFitBox も同じ。純粋（R2）。
 */
import type { Paragraph } from "./slide-schema";
import type { PlaceholderStyle } from "./template-loader";
import { extraInsetWidthIn, insetHeightIn } from "./text-insets";
import { baseLineFactor, gapAbovePt, lineFactor, paragraphIndent, withNumberRoom } from "./list-indent";
import { endsInWidow, LINE_HEIGHT, measureLines } from "./title-fit";

/** 見積もりに要る枠の情報。 */
export type FitStyle = Pick<PlaceholderStyle, "w" | "h" | "fontSize" | "levelFontSizes" | "levelSpacing" | "insets">;


/** 本文に要る行数（段落の間隔も lvl1 の行数に直して足す）と、枠に入る行数。どちらも端数つき。 */
export function bodyTextFit(paragraphs: readonly Paragraph[], style: FitStyle): { lines: number; maxLines: number } {
  const linePt = style.fontSize * LINE_HEIGHT * baseLineFactor(style.levelSpacing);
  return { lines: bodyTextHeightPt(paragraphs, style) / linePt, maxLines: Math.max(style.h * 72 - insetHeightIn(style) * 72, 0) / linePt };
}

/** 字下げ（と、既定より広い左右の余白）を除いた、段落の幅（inch）。 */
export const paragraphWidthIn = (p: Paragraph, style: FitStyle) => style.w - extraInsetWidthIn(style) - paragraphIndent(p, style.levelSpacing).marL / 72;
/** 段落の文字の大きさ（入れ子の段は、その段の大きさ）。 */
export const paragraphSizePt = (p: Paragraph, style: FitStyle) => (p.bullet && p.level ? style.levelFontSizes?.[p.level - 1] : undefined) ?? style.fontSize;

/** 最後の行に 1〜2 文字だけ残る段落があるか。 */
export const hasWidow = (paragraphs: readonly Paragraph[], style: FitStyle): boolean =>
  withNumberRoom(paragraphs, style).some((p) => endsInWidow(p, { w: paragraphWidthIn(p, style) }, paragraphSizePt(p, style)));

/** 本文の高さの見積もり（pt・段落の間隔込み、枠の内側の余白は含まない）。 */
export function bodyTextHeightPt(paragraphs: readonly Paragraph[], style: FitStyle): number {
  return withNumberRoom(paragraphs, style).reduce((sum, p, i) => {
    const pt = paragraphSizePt(p, style);
    return sum + measureLines([p], { w: paragraphWidthIn(p, style), h: 0 }, pt).lines * pt * LINE_HEIGHT * lineFactor(p, style.levelSpacing) + gapAbovePt(paragraphs, i, style.levelSpacing, style.fontSize);
  }, 0);
}
