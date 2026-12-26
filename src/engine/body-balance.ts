/**
 * body-balance.ts — 文字だけのスライドの本文を、余白の分だけ下げて上下の中央寄りに置く（#977）。
 *
 * 箇条書き 3 行のようなスライドは、本文が枠の上端に張り付いて下半分が空き、「途中で終わっている」ように見える。
 * 文字の大きさは変えず（ページごとに大きさが変わると資料の統一感が落ちる・オーナー決定）、置く高さだけを整える。
 *
 *  - 対象: ゆったり組む指定（行間 100% 超）の本文枠を持つテンプレ＝配布資料を除く同梱テンプレ。社外のテンプレは
 *    loader が行間を読まないので対象にならず、同じ layout をそのまま返す。
 *  - 列・比較・カードは全部の列を同じだけ下げる（列どうしの頭がそろったまま）。すぐ上の見出しラベルも一緒に動く。
 *  - 手順は番号の矢印・手順名・本文の組ごと下げる（#975）。
 *  - 図・表・画像・コードのあるスライド、章扉・締めは動かさない。
 *
 * arrangedLayout（body-arrange-layout）から呼ばれ、プレビュー・書き出し・診断が同じ layout を読む（R8）。
 * 枠は下端を変えずに上端だけ下げるので、PowerPoint で行を足しても元の枠の下端まで入る。純粋（R2）。
 */
import type { SlideIR } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import { isBlankParagraphs } from "./placeholder-binding";
import { detectGroups } from "./group-layout";
import { isGroupedLayout, slideBindingPlan } from "./group-binding";
import { isGroupedSlide } from "./slide-markers";
import { slideFigures } from "./slide-figures";
import { fieldSlotOf } from "./field-rows";
import { layoutRole, placeholderRole } from "./template-catalog";
import { baseLineFactor } from "./list-indent";
import { bodyTextHeightPt } from "./text-fit";
import { withShapeXfrm } from "./ooxml-geom";

/** 余った高さのうち、本文の上に回す割合。真ん中（0.5）より少し上が、見出しとのつながりを保って見える。 */
const TOP_SHARE = 0.3;
/** 余りがこれより少なければ動かさない（ほぼ詰まったスライドを数ポイントだけ動かしても意味がない）。 */
const MIN_FREE_IN = 0.8;
const INSET_IN = 0.1; // text-fit の枠の内側の余白
const EMU_PER_IN = 914400;
const ROLES = new Set(["content", "columns", "compare", "summary", "process"]);

const isRoomy = (p: PlaceholderInfo) => baseLineFactor(p.style.levelSpacing) > 1;

/** 本文を下げる量（inch）と、動かす枠の idx。動かさないときは undefined。 */
function plan(slide: SlideIR, layout: Pick<LayoutInfo, "name" | "placeholders">): { dy: number; idxs: Set<string> } | undefined {
  if (!ROLES.has(layoutRole(layout.name)) || !layout.placeholders.some(isRoomy)) return undefined;
  if (slideFigures(slide).length > 0) return undefined;
  const full = layout as LayoutInfo; // 束縛は枠だけを読む
  const grouped = isGroupedSlide(slide) && isGroupedLayout(full);
  if (layoutRole(layout.name) === "summary" && !grouped) return undefined; // 目次・まとめは専用の面に載る
  const bound = new Map(slideBindingPlan(slide, full).assignments.map((a) => [a.placeholder.idx, a.content.content] as const)); // 束縛の正本（ADR-0030）
  const filled = layout.placeholders.filter((p) => { const c = bound.get(p.idx); return !!c && !isBlankParagraphs(c.paragraphs); });
  const bodies = filled.filter((p) => isRoomy(p) && placeholderRole(p) === "body" && !fieldSlotOf(p));
  if (bodies.length === 0) return undefined;
  const top = Math.min(...bodies.map((p) => p.style.y));
  if (bodies.some((p) => p.style.y > top + 0.5)) return undefined; // 上下に並ぶ枠は、下げると互いに重なる
  const free = Math.min(...bodies.map((p) => p.style.h - 2 * INSET_IN - bodyTextHeightPt(bound.get(p.idx)!.paragraphs, p.style) / 72));
  if (free < MIN_FREE_IN) return undefined;
  // 本文のすぐ上にあるラベル（比較の選択肢名・カードの見出し）は本文と一緒に動かす。
  // 手順は番号の矢印も含めて組の枠を全部動かす。
  const cells = new Set(slide.groupKind === "step" ? detectGroups(full)?.groups.flat().map((c) => c.phIdx) : []);
  const labels = filled.filter((l) => cells.has(l.idx) || !isRoomy(l) && placeholderRole(l) === "body" && !fieldSlotOf(l)
    && bodies.some((b) => l.style.x < b.style.x + b.style.w && b.style.x < l.style.x + l.style.w && l.style.y < b.style.y && b.style.y - (l.style.y + l.style.h) < 0.4));
  return { dy: free * TOP_SHARE, idxs: new Set([...bodies, ...labels].map((p) => p.idx)) };
}

/** 本文を中央寄りに下げた layout。対象外なら同じ object（byte-identical）。 */
export function balancedLayout<L extends Pick<LayoutInfo, "placeholders">>(slide: SlideIR, layout: L & { name?: string }): L {
  if (!layout.name) return layout;
  const p = plan(slide, layout as L & { name: string });
  if (!p) return layout;
  const emu = (v: number) => Math.round(v * EMU_PER_IN);
  return {
    ...layout,
    placeholders: layout.placeholders.map((ph) => {
      if (!p.idxs.has(ph.idx)) return ph;
      const { x, y, w, h } = ph.style;
      const box = { x, y: y + p.dy, w, h: isRoomy(ph) ? h - p.dy : h };
      return { ...ph, style: { ...ph.style, ...box }, shapeXml: withShapeXfrm(ph.shapeXml, { x: emu(box.x), y: emu(box.y), cx: emu(box.w), cy: emu(box.h) }) };
    }),
  };
}
