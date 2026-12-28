/**
 * col-groups.ts — #1267: 見出しと本文の枠を並べたレイアウト（比較・カード・数値・手順）を名前で指定し、中身を `<!-- col -->`
 * で区切ったスライド。純粋（R2）。
 *
 * `<!-- col -->` は組の印ではないので、ふつうの束縛では 1 つ目の列が 1 つ目の見出しの枠に、2 つ目の列が 1 つ目の本文の枠に
 * 入り、右の列の中身が左の列に出ていた。列の数が組の数に収まり、列が「見出し＋本文」で書かれていれば、レイアウトの組として
 * 描く。枠の数だけ区切った原稿（見出しだけの列、本文だけの列）は、これまでどおり枠の順に入れる。
 *
 * 描くとき（drawnSlide）と、フォームの欄を決めるときだけ使う。保存するスライドと Markdown は `<!-- col -->` のまま。
 */
import type { SlideIR } from "./slide-schema";
import type { LayoutInfo } from "./template-loader";
import { columnOrdinals } from "./figure-placement";
import { detectGroups, type GroupSlot } from "./group-layout";

const hasText = (p: SlideIR["placeholders"][number]["paragraphs"][number]) => p.segments.some((s) => s.text.trim() !== "");
/** 見出しと、その下の文の両方を持つ列か。 */
const isItem = (c: SlideIR["placeholders"][number]) => /^[1-9]$/.test(c.idx) && c.paragraphs.some((p) => p.heading && hasText(p)) && c.paragraphs.some((p) => !p.heading && hasText(p));
const textSlots = (group: readonly GroupSlot[]) => group.filter((s) => s.role !== "chrome" && s.role !== "picture").length;

/** 列をレイアウトの組として読んだスライド。当てはまらなければ同じ object。 */
export function columnsAsGroups(slide: SlideIR, layout: LayoutInfo | undefined): SlideIR {
  if (!layout || slide.groupKind || slide.arrange || slide.sectionBreak || !slide.placeholders.some(isItem)) return slide;
  const columns = columnOrdinals(slide).length;
  const shape = columns > 1 ? detectGroups(layout) : null;
  return shape && columns <= shape.groups.length && textSlots(shape.groups[0]) > 1 ? { ...slide, groupKind: shape.kind } : slide;
}
