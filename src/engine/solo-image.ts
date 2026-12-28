/**
 * solo-image.ts — 文の無い画像 1 枚のスライドで、画像の枠を本文の枠まで広げる（純粋ロジック R2）。
 *
 * 画像だけのスライドは「左に文・右に画像」のレイアウト（Media.1Body+1Image）に入る。文が無いと左半分が空き、画像が
 * 右へ寄って見える。SlideCraft のテンプレート（flush の枠）だけが対象で、置き場所を指定した画像（rect）と背景の画像は
 * 動かさない。arrangedLayout から呼ばれ、プレビュー・書き出し・診断が同じ layout を読む（R8）。
 */
import type { SlideIR } from "./slide-schema";
import type { DecoRect, LayoutInfo, PlaceholderInfo } from "./template-loader";
import { placeAt } from "./body-split";
import { placedFigures } from "./figure-placement";
import { isBlankParagraphs } from "./placeholder-binding";
import { placeholderRole } from "./template-catalog";
import { bodyPlaceholders } from "./visual-placement";
import { boundsOf } from "./template-finish";

export function soloImageLayout<L extends Pick<LayoutInfo, "placeholders"> & Partial<Pick<LayoutInfo, "decorations">>>(slide: SlideIR, layout: L): L {
  const placed = placedFigures(slide);
  const image = placed.length === 1 ? placed[0].figure : undefined;
  if (image?.kind !== "image" || image.rect || image.behind) return layout;
  if (slide.placeholders.some((p) => /^[1-9]$/.test(p.idx) && !isBlankParagraphs(p.paragraphs))) return layout;
  const frames = layout.placeholders.filter((p) => placeholderRole(p) === "picture");
  const bodies = bodyPlaceholders(layout.placeholders).filter((p) => p.flush);
  if (frames.length !== 1 || bodies.length !== 1) return layout;
  const frame = boundsOf([frames[0].style, bodies[0].style]);
  const cards = (layout.decorations ?? []).filter((d) => d.panelXml);
  if (cards.length > 0) { // カードの型: 2 枚のカードを、最背面の 1 枚でつなぐ
    const card = boundsOf(cards);
    return withFrame(layout, frames[0], { ...frame, y: card.y + CARD_PAD, h: card.h - 2 * CARD_PAD }, [{ ...cards[0], ...card }]);
  }
  return withFrame(layout, frames[0], frame);
}

/** カードと画像の間の余白（説明の 1 行は、画像の側が場所を譲る）。 */
const CARD_PAD = 0.4;

function withFrame<L extends Pick<LayoutInfo, "placeholders">>(layout: L, frame: PlaceholderInfo, box: { x: number; y: number; w: number; h: number }, slidePanels?: DecoRect[]): L {
  return { ...layout, ...(slidePanels ? { slidePanels } : {}), placeholders: layout.placeholders.map((p) => (p === frame ? placeAt(p, box) : p)) };
}
