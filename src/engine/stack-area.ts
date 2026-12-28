/**
 * stack-area.ts — #1074: 本文の上下に「文章・図」を積んでよい面を、レイアウトから 1 つ決める。純粋（R2）。
 *
 *  - 本文の枠が 1 つ: その枠。
 *  - 左右に並ぶ 2 枠: 2 枠を合わせた面。ただし列ごとの飾り（カード・見出しの帯・列の間の罫線や文字）があるレイアウトは、
 *    合わせると飾りをまたぐので undefined（body-auto-stack が本文 1 枠のレイアウトに替える）。
 *
 * カタログ（レイアウトを選ぶとき）と body-auto-stack（置くとき）が同じ答えを読む（R8）。
 */
import type { DecoRect, LayoutInfo, PlaceholderInfo, PlaceholderStyle } from "./template-loader";
import { decoOverlap } from "./deco-line";
import type { Box } from "./draw-target";

export interface StackArea {
  box: Box;
  /** 文章の体裁（1 つ目の本文枠）。 */
  style: PlaceholderStyle;
}

type Obstacles = Partial<Pick<LayoutInfo, "decorations" | "images" | "staticTexts">>;

/** 列の見出しらしい文字が本文枠の上に離れて置かれる幅（インチ）。 */
const HEADING_IN = 0.8;

const overlap = (a: Box, b: Box) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};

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
  const splits = (over: (b: Box) => number) => {
    const [onA, onB] = [a, b].map((col) => over(col) > 0.5 * col.w * col.h);
    return onA !== onB || (over(gap) > 0 && !(onA && onB));
  };
  const others = layout.placeholders.filter((p) => !bodies.includes(p)).map((p) => p.style);
  // 傾いた飾りは見える所で測る。枠線だけの囲みや線も、列を分けて見せるので塗りと同じに数える。
  const shape = ({ x, y, w, h, rot }: DecoRect) => ({ x, y, w, h, rot });
  if ((layout.decorations ?? []).some((d) => splits((area) => decoOverlap(shape(d), area)))) return undefined;
  if ([...(layout.images ?? []), ...others].some((d: Box) => splits((area) => overlap(d, area)))) return undefined;
  const headed = { ...box, y: y - HEADING_IN, h: box.h + HEADING_IN };
  if ((layout.staticTexts ?? []).some((s) => overlap(s.style, headed) > 0)) return undefined;
  return { box, style: a };
}
