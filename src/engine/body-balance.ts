/**
 * body-balance.ts — 内容の少ないスライドの本文を、枠の高さに合わせて広げ、上下の中央寄りに置く（#977）。
 *
 * 箇条書き 3 行のようなスライドは、本文が枠の上端に張り付いて下半分が空き、「途中で終わっている」ように見える。
 * 文字の大きさは変えず（ページごとに大きさが変わると資料の統一感が落ちる・オーナー決定）、項目の間と置く高さを整える。
 *
 *  - 対象: ゆったり組む指定（行間 100% 超）の本文枠を持つテンプレ＝配布資料を除く同梱テンプレ。社外のテンプレは
 *    loader が行間を読まないので対象にならず、同じ layout をそのまま返す。
 *  - 列・比較・カードは全部の列を同じだけ下げる（列どうしの頭がそろったまま）。すぐ上の見出しラベルも一緒に動く。
 *  - 手順は番号の矢印・手順名・本文の組ごと下げる（#975）。
 *  - 項目の間は、本文が枠の FILL を占めるまで広げる（上限 MAX_SPREAD 倍）。列は同じ倍率にして行をそろえる。手順は
 *    組ごとの並びが決まっているので広げない。
 *  - 図（箱と線の図）の横の本文は、枠の中央に描かれる図と高さがそろうように真ん中へ置く。
 *  - 列ごとに面や区切り線があるレイアウトと目次は、下げずに項目の間だけを広げる（面の上端から読ませる）。
 *  - 表・グラフ・画像・コードのあるスライド、章扉・締めは動かさない。
 *
 * arrangedLayout（body-arrange-layout）から呼ばれ、プレビュー・書き出し・診断が同じ layout を読む（R8）。
 * 枠は下端を変えずに上端だけ下げるので、PowerPoint で行を足しても元の枠の下端まで入る。純粋（R2）。
 */
import type { FigureBlock, SlideIR } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import { isBlankParagraphs } from "./placeholder-binding";
import { detectGroups } from "./group-layout";
import { isGroupedLayout, slideBindingPlan } from "./group-binding";
import { isGroupedSlide } from "./slide-markers";
import { slideFigures } from "./slide-figures";
import { isChartSpec, nativeDiagramSpec } from "./figure-draw-region";
import { fieldSlotOf } from "./field-rows";
import { layoutRole, placeholderRole } from "./template-catalog";
import { baseLineFactor } from "./list-indent";
import { bodyTextHeightPt } from "./text-fit";
import { withShapeXfrm } from "./ooxml-geom";

/** 余った高さのうち、本文の上に回す割合。続けて見たときに本文の始まる高さがページごとに動かないよう、わずかに下げるだけにする。 */
const TOP_SHARE = 0.12;
/** 図の横の本文は、枠の中央に描かれる図と高さをそろえる。 */
const TOP_SHARE_BESIDE_FIGURE = 0.5;
/** 本文がこの割合を占めるまで、項目の間を広げる。 */
const FILL = 0.65;
/** 広げる上限（テンプレの段落のあき＝半行の何倍か）。これを超えると、ひとまとまりの箇条書きに見えない。 */
const MAX_SPREAD = 4;
/** 余りがこれより少なければ動かさない（ほぼ詰まったスライドを数ポイントだけ動かしても意味がない）。 */
const MIN_FREE_IN = 0.8;
const INSET_IN = 0.1; // text-fit の枠の内側の余白
const EMU_PER_IN = 914400;
const ROLES = new Set(["content", "columns", "compare", "summary", "process"]);

const AGENDA = /^Summary\.1Agenda/;

/** 列ごとに面や区切り線があるか。その上端から読み始めるので、本文だけを下げると面の中で浮いて見える。 */
function hasColumnFrames(layout: Pick<LayoutInfo, "placeholders"> & { decorations?: LayoutInfo["decorations"] }): boolean {
  const cols = layout.placeholders.filter((p) => placeholderRole(p) === "body" && /^[1-9]$/.test(p.idx)).map((p) => p.style);
  if (cols.length < 2) return false;
  return (layout.decorations ?? []).some((d) => {
    const on = cols.filter((c) => c.x >= d.x - 0.01 && c.x + c.w <= d.x + d.w + 0.01 && c.y >= d.y - 0.01 && c.y + c.h <= d.y + d.h + 0.01).length;
    const between = d.w < 0.05 && cols.some((c) => c.x + c.w <= d.x) && cols.some((c) => c.x >= d.x + d.w);
    return between || (on > 0 && on < cols.length);
  });
}

const isRoomy = (p: PlaceholderInfo) => baseLineFactor(p.style.levelSpacing) > 1;

interface Balance { dy: number; spread: number; idxs: Set<string> }

/** 箱と線の図だけか（グラフは枠いっぱいに描かれるので、横の本文も枠の上端からのままでよい）。 */
const onlyCentredFigures = (figures: readonly FigureBlock[]) =>
  figures.every((f) => { const spec = nativeDiagramSpec(f); return !!spec && !isChartSpec(spec); });

/** 本文を下げる量（inch）、項目の間の倍率、動かす枠の idx。動かさないときは undefined。 */
function plan(slide: SlideIR, layout: Pick<LayoutInfo, "name" | "placeholders">): Balance | undefined {
  if (!ROLES.has(layoutRole(layout.name)) || !layout.placeholders.some(isRoomy)) return undefined;
  const figures = slideFigures(slide);
  if (!onlyCentredFigures(figures)) return undefined;
  const full = layout as LayoutInfo; // 束縛は枠だけを読む
  const grouped = isGroupedSlide(slide) && isGroupedLayout(full);
  const agenda = AGENDA.test(layout.name); // 目次の面は縦に長いので、項目の間だけを面いっぱいに広げる
  if (layoutRole(layout.name) === "summary" && !grouped && !agenda) return undefined;
  const bound = new Map(slideBindingPlan(slide, full).assignments.map((a) => [a.placeholder.idx, a.content.content] as const)); // 束縛の正本（ADR-0030）
  const filled = layout.placeholders.filter((p) => { const c = bound.get(p.idx); return !!c && !isBlankParagraphs(c.paragraphs); });
  const bodies = filled.filter((p) => isRoomy(p) && placeholderRole(p) === "body" && !fieldSlotOf(p));
  if (bodies.length === 0) return undefined;
  const top = Math.min(...bodies.map((p) => p.style.y));
  if (bodies.some((p) => p.style.y > top + 0.5)) return undefined; // 上下に並ぶ枠は、下げると互いに重なる
  const heightIn = (p: PlaceholderInfo, spread = 1) => bodyTextHeightPt(bound.get(p.idx)!.paragraphs, spreadStyle(p, spread)) / 72;
  const room = (p: PlaceholderInfo) => p.style.h - 2 * INSET_IN;
  if (Math.min(...bodies.map((p) => room(p) - heightIn(p))) < MIN_FREE_IN) return undefined;
  // 高さは倍率の 1 次式なので、倍率 1 と 2 の差から、枠の FILL に届く倍率が出る。項目が 1 つの枠は制約しない。
  const reach = slide.groupKind === "step" ? [] : bodies.flatMap((p) => {
    const perUnit = heightIn(p, 2) - heightIn(p);
    return perUnit > 0 ? [1 + (room(p) * FILL - heightIn(p)) / perUnit] : [];
  });
  const spread = reach.length ? Math.max(1, Math.min(MAX_SPREAD, ...reach)) : 1;
  const free = Math.min(...bodies.map((p) => room(p) - heightIn(p, spread)));
  // 本文のすぐ上にあるラベル（比較の選択肢名・カードの見出し）は本文と一緒に動かす。
  // 手順は番号の矢印も含めて組の枠を全部動かす。
  const cells = new Set(slide.groupKind === "step" ? detectGroups(full)?.groups.flat().map((c) => c.phIdx) : []);
  const labels = filled.filter((l) => cells.has(l.idx) || !isRoomy(l) && placeholderRole(l) === "body" && !fieldSlotOf(l)
    && bodies.some((b) => l.style.x < b.style.x + b.style.w && b.style.x < l.style.x + l.style.w && l.style.y < b.style.y && b.style.y - (l.style.y + l.style.h) < 0.4));
  if (figures.length === 0 && (agenda || (slide.groupKind !== "step" && hasColumnFrames(layout)))) return { dy: 0, spread, idxs: new Set(bodies.map((p) => p.idx)) };
  return { dy: free * (figures.length ? TOP_SHARE_BESIDE_FIGURE : TOP_SHARE), spread, idxs: new Set([...bodies, ...labels].map((p) => p.idx)) };
}

/** 項目の間を `spread` 倍にした枠の体裁。プレビュー・書き出し・溢れの見積もりは、これを list-indent で読む。 */
function spreadStyle(p: PlaceholderInfo, spread: number): PlaceholderInfo["style"] {
  const levels = p.style.levelSpacing;
  return spread === 1 || !levels ? p.style : { ...p.style, levelSpacing: levels.map((l, i) => (i === 0 ? { ...l, spread } : l)) };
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
      return { ...ph, style: { ...(isRoomy(ph) ? spreadStyle(ph, p.spread) : ph.style), ...box }, shapeXml: withShapeXfrm(ph.shapeXml, { x: emu(box.x), y: emu(box.y), cx: emu(box.w), cy: emu(box.h) }) };
    }),
  };
}
