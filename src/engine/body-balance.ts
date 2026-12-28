/**
 * body-balance.ts — 内容の少ないスライドの箇条書きの間を、枠の高さに合わせて広げる（#977）。
 *
 * 箇条書き 3 行のようなスライドは、下半分が空き、「途中で終わっている」ように見える。文字の大きさは変えず（ページごとに
 * 大きさが変わると資料の統一感が落ちる・オーナー決定）、項目の間を広げる。
 *
 *  - 対象: ゆったり組む指定（行間 100% 超）の本文枠を持つ同梱テンプレ。社外のテンプレは loader が行間を読まないので対象に
 *    ならず、同じ layout をそのまま返す。
 *  - 本文の始まる高さは、どのページでも枠の上端のまま動かさない。
 *  - 本文が枠の FILL を占めるまで広げる。上限 MAX_SPREAD を低くして、続けて見たときに行の間隔がページで大きく変わらない
 *    ようにする。図・表・グラフの横や上の文も同じ規則。並ぶ列は同じ倍率にして行をそろえる。
 *  - コードのあるスライド、章扉・締めは広げない。
 *
 * arrangedLayout（body-arrange-layout）から呼ばれ、プレビュー・書き出し・診断が同じ layout を読む（R8）。純粋（R2）。
 */
import { insetHeightIn } from "./text-insets";
import type { SlideIR } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import { isBlankParagraphs } from "./placeholder-binding";
import { isGroupedLayout, slideBindingPlan } from "./group-binding";
import { isGroupedSlide } from "./slide-markers";
import { slideFigures } from "./slide-figures";
import { fieldSlotOf } from "./field-rows";
import { layoutRole, placeholderRole } from "./template-catalog";
import { baseLineFactor } from "./list-indent";
import { bodyTextHeightPt } from "./text-fit";

/** 本文がこの割合を占めるまで、項目の間を広げる。 */
const FILL = 0.65;
/** 広げる上限（テンプレの段落のあき＝半行の何倍か）。 */
export const MAX_SPREAD = 2.5;
/** 余りがこれより少なければ広げない（ほぼ詰まったスライドを数ポイントだけ広げても意味がない）。 */
const MIN_FREE_IN = 0.8;
const ROLES = new Set(["content", "columns", "compare", "summary", "process"]);

const AGENDA = /^Summary\.1Agenda/;

const isRoomy = (p: PlaceholderInfo) => baseLineFactor(p.style.levelSpacing) > 1;

/** 項目の間の倍率と、広げる枠の idx。広げないときは undefined。 */
function plan(slide: SlideIR, layout: Pick<LayoutInfo, "name" | "placeholders">): { spread: number; idxs: Set<string> } | undefined {
  if (!ROLES.has(layoutRole(layout.name)) || !layout.placeholders.some(isRoomy)) return undefined;
  if (slideFigures(slide).some((f) => f.kind === "code")) return undefined;
  const full = layout as LayoutInfo; // 束縛は枠だけを読む
  if (layoutRole(layout.name) === "summary" && !(isGroupedSlide(slide) && isGroupedLayout(full)) && !AGENDA.test(layout.name)) return undefined;
  const bound = new Map(slideBindingPlan(slide, full).assignments.map((a) => [a.placeholder.idx, a.content.content] as const)); // 束縛の正本（ADR-0030）
  const bodies = layout.placeholders.filter((p) => {
    const c = bound.get(p.idx);
    return !!c && !isBlankParagraphs(c.paragraphs) && isRoomy(p) && placeholderRole(p) === "body" && !fieldSlotOf(p);
  });
  if (bodies.length === 0) return undefined;
  const heightIn = (p: PlaceholderInfo, spread = 1) => bodyTextHeightPt(bound.get(p.idx)!.paragraphs, spreadStyle(p.style, spread)) / 72;
  const room = (p: PlaceholderInfo) => p.style.h - insetHeightIn(p.style);
  if (Math.min(...bodies.map((p) => room(p) - heightIn(p))) < MIN_FREE_IN) return undefined;
  // 高さは倍率の 1 次式なので、倍率 1 と 2 の差から、枠の FILL に届く倍率が出る。項目が 1 つの枠は制約しない。
  const reach = bodies.flatMap((p) => {
    const perUnit = heightIn(p, 2) - heightIn(p);
    return perUnit > 0 ? [1 + (room(p) * FILL - heightIn(p)) / perUnit] : [];
  });
  const spread = Math.min(MAX_SPREAD, ...reach);
  return reach.length > 0 && spread > 1 ? { spread, idxs: new Set(bodies.map((p) => p.idx)) } : undefined;
}

/** 項目の間を `spread` 倍にした枠の体裁。プレビュー・書き出し・溢れの見積もりは、これを list-indent で読む。 */
export function spreadStyle<S extends Pick<PlaceholderInfo["style"], "levelSpacing">>(style: S, spread: number): S {
  const levels = style.levelSpacing;
  return spread === 1 || !levels ? style : { ...style, levelSpacing: levels.map((l, i) => (i === 0 ? { ...l, spread } : l)) };
}

/** 項目の間を広げた layout。対象外なら同じ object（byte-identical）。 */
export function balancedLayout<L extends Pick<LayoutInfo, "placeholders">>(slide: SlideIR, layout: L & { name?: string }): L {
  const p = layout.name ? plan(slide, layout as L & { name: string }) : undefined;
  if (!p) return layout;
  return { ...layout, placeholders: layout.placeholders.map((ph) => (p.idxs.has(ph.idx) ? { ...ph, style: spreadStyle(ph.style, p.spread) } : ph)) };
}
