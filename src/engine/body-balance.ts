/**
 * body-balance.ts — 内容の少ないスライドの箇条書きの間を、枠の高さに合わせて広げる（#977）。
 *
 * 箇条書き 3 行のようなスライドは、下半分が空き、「途中で終わっている」ように見える。文字の大きさは変えず（ページごとに
 * 大きさが変わると資料の統一感が落ちる・オーナー決定）、項目の間を広げる。
 *
 *  - 対象: 段落のあき（spcBef）が指定してある本文枠。会社のテンプレートも、文字の大きさと始まる高さはそのままで、項目の間
 *    だけを広げる（実物の PowerPoint で、3 行だけのページの下が大きく空いて見えたため）。広げても、あきは MAX_GAP_LINES 行まで。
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
import { placeholderRole, roleOfLayout } from "./template-catalog";
import { baseLineFactor } from "./list-indent";
import { bodyTextHeightPt } from "./text-fit";

/** 本文がこの割合を占めるまで、項目の間を広げる。 */
export const FILL = 0.65;
/** 広げる上限（テンプレの段落のあき＝半行の何倍か）。 */
export const MAX_SPREAD = 2.5;
/** 広げたあきの上限（行）。同梱テンプレート（半行 × MAX_SPREAD）と同じ。 */
const MAX_GAP_LINES = 1.25;
/** 余りがこれより少なければ広げない（ほぼ詰まったスライドを数ポイントだけ広げても意味がない）。 */
const MIN_FREE_IN = 0.8;
const LINE_EM = 1.2;
const ROLES = new Set(["content", "columns", "compare", "summary", "process"]);

const AGENDA = /^Summary\.1Agenda/;

/** 段落のあきがある枠だけ広げられる（あき 0 は何倍しても 0）。 */
const canSpread = (p: PlaceholderInfo) => { const b = p.style.levelSpacing?.[0]?.before; return !!b && ("pt" in b ? b.pt : b.lines) > 0; };

/** 見出しの枠（1 段落）は、間が無いので余りの判定から外す。同梱テンプレートでは、行間の広い枠だけが本文。 */
const isList = (p: PlaceholderInfo, paragraphs: number) => baseLineFactor(p.style.levelSpacing) > 1 || paragraphs > 1;

/** 項目の間の倍率と、広げる枠の idx。広げないときは undefined。 */
function plan(slide: SlideIR, layout: Pick<LayoutInfo, "name" | "placeholders">): { spread: number; idxs: Set<string> } | undefined {
  const role = roleOfLayout(layout);
  if (!ROLES.has(role) || !layout.placeholders.some(canSpread)) return undefined;
  if (slideFigures(slide).some((f) => f.kind === "code")) return undefined;
  const full = layout as LayoutInfo; // 束縛は枠だけを読む
  if (role === "summary" && !(isGroupedSlide(slide) && isGroupedLayout(full)) && !AGENDA.test(layout.name)) return undefined;
  const bound = new Map(slideBindingPlan(slide, full).assignments.map((a) => [a.placeholder.idx, a.content.content] as const)); // 束縛の正本（ADR-0030）
  const bodies = layout.placeholders.filter((p) => {
    const c = bound.get(p.idx);
    return !!c && !isBlankParagraphs(c.paragraphs) && canSpread(p) && isList(p, c.paragraphs.length) && placeholderRole(p) === "body" && !fieldSlotOf(p);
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
  const caps = bodies.map((p) => {
    const b = p.style.levelSpacing![0].before!;
    return MAX_GAP_LINES / ("pt" in b ? b.pt / (p.style.fontSize * LINE_EM) : b.lines);
  });
  const spread = Math.min(MAX_SPREAD, ...caps, ...reach);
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
