/**
 * stack-area.ts — #1074: 本文の上下に「文章・図」を積んでよい面を、レイアウトから 1 つ決める。純粋（R2）。
 *
 *  - 本文の枠が 1 つ: その枠。
 *  - 左右に並ぶ 2 枠: 2 枠を合わせた面。ただし列ごとの飾り（カード・見出しの帯・列の間の罫線や文字）があるレイアウトは、
 *    合わせると飾りをまたぐので undefined（body-auto-stack が本文 1 枠のレイアウトに替える）。
 *
 * カタログ（レイアウトを選ぶとき）と body-auto-stack（置くとき）が同じ答えを読む（R8）。
 */
import { decoOverlap, type DecoBox } from "./deco-line";
import type { LayoutInfo, PlaceholderInfo, PlaceholderStyle } from "./template-loader";
import type { Box } from "./draw-target";

export interface StackArea {
  box: Box;
  /** 文章の体裁（1 つ目の本文枠）。 */
  style: PlaceholderStyle;
}

type Obstacles = Partial<Pick<LayoutInfo, "decorations" | "images" | "staticTexts">>;

/** 列の見出しらしい文字が本文枠の上に離れて置かれる幅（インチ）。 */
const HEADING_IN = 0.8;

/** 枠線だけの囲み・薄い面も、列を分けて見せるものなので、塗った面と同じに測る（斜めの線は slantedDivider が見る）。 */
const asFace = (d: DecoBox): DecoBox => (d.line ? d : { ...d, hollow: false, alpha: 1 });

/** 飾りが枠の半分より広く掛かるか。回した飾りは実際に掛かる所を測り、線は面と数えない（deco-line）。 */
const covers = (d: DecoBox, b: Box) => decoOverlap(d, b) > 0.5 * b.w * b.h;

/** 列の間を区切る斜めの線か（立っていて、中央が列の間にある）。水平・垂直の線は細い箱なので、箱として見る。 */
const slantedDivider = (d: DecoBox, gap: Box) => !!d.line && d.h > d.w && d.x + d.w / 2 >= gap.x && d.x + d.w / 2 <= gap.x + gap.w && d.y < gap.y + gap.h && d.y + d.h > gap.y;

/** 左右に並ぶ 2 枠か（上下に並ぶ枠・重なる枠は対象外）。 */
export function sideBySide(l: Box, r: Box): boolean {
  return l.x + l.w <= r.x + 0.01 && r.y < l.y + l.h && l.y < r.y + r.h;
}

/** `bodies` は本文の枠（番号順）、`layout` はそのレイアウトの全部の枠と飾り。 */
export function stackArea(bodies: readonly PlaceholderInfo[], layout: Pick<LayoutInfo, "placeholders"> & Obstacles): StackArea | undefined {
  const [a, b] = bodies.map((p) => p.style);
  if (!a || bodies.length > 2 || !(a.w > 0 && a.h > 0 && a.fontSize > 0)) return undefined;
  if (!b) return { box: { x: a.x, y: a.y, w: a.w, h: a.h }, style: a };
  if (!sideBySide(a, b)) return undefined;
  const y = Math.min(a.y, b.y);
  const box = { x: a.x, y, w: b.x + b.w - a.x, h: Math.max(a.y + a.h, b.y + b.h) - y };
  const gap = { x: a.x + a.w, y, w: Math.max(0.02, b.x - a.x - a.w), h: box.h };
  // 面の全体に敷かれた飾りはよい。片方の列だけ・列の間だけに掛かるものは、合わせた面を分けて見せる。
  const splits = (d: DecoBox) => slantedDivider(d, gap) || covers(d, a) !== covers(d, b) || (decoOverlap(d, gap) > 0 && !(covers(d, a) && covers(d, b)));
  const others = layout.placeholders.filter((p) => !bodies.includes(p)).map((p) => p.style);
  if ([...(layout.decorations ?? []), ...(layout.images ?? []), ...others].map(asFace).some(splits)) return undefined;
  const headed = { ...box, y: y - HEADING_IN, h: box.h + HEADING_IN };
  if ((layout.staticTexts ?? []).some((s) => decoOverlap(s.style, headed) > 0)) return undefined;
  return { box, style: a };
}
