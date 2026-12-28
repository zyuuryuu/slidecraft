/**
 * table-colors.ts — the colours a native table is drawn with, from the template's theme (#869). The PPTX export writes
 * the theme references, the preview the resolved hex (R8). Pure (R2).
 */
import { luminance } from "./ooxml-resolve";

// Hex colours (no #). Header = the theme's accent1 / readable lt1 or dk1, bold (#869); body = white or banded / dark text.
const HEADER_FILL = "1E2761"; // テーマ色が読めない入力の従来色
const HEADER_TEXT = "FFFFFF";
export const BODY_TEXT = "1E293B";
export const BAND_FILL = "F1F4F9";
export const BORDER = "C8D0DC";
/** A change up and down: green and red on every template, in tables and in waterfall charts (series-colors.ts). */
export const CHANGE_UP = "10B981";
export const CHANGE_DOWN = "EF4444";

/** 表のヘッダの色（#869）。PPTX はテーマ参照（fillScheme / textScheme があれば schemeClr）で書き、プレビューは
 *  fill / text の解決済みの色で描く（同じ関数・R8）。 */
export interface TableHeaderColors {
  fill: string;
  text: string;
  fillScheme?: "accent1";
  textScheme?: "lt1" | "dk1";
  /** 本文行の色（テーマの lt1 / dk1 から）。無ければ従来の白・縞・罫線。 */
  body?: { fill: string; text: string; band: string; border: string; fillScheme: "lt1"; textScheme: "dk1" };
}

/** a に b を t（0〜1）だけ混ぜた色。 */
export function mix(a: string, b: string, t: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  return [0, 2, 4].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, "0")).join("").toUpperCase();
}

export const contrast = (a: string, b: string): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** 塗り＝テーマの accent1。文字＝lt1 が塗りに対し 4.5:1 以上なら lt1、そうでなければ lt1 と dk1 の比の高い方。
 *  accent1 が無い（テーマを読めない）ときは従来の紺／白。本文行は地＝lt1・文字＝dk1・縞＝dk1 を 6%・罫線＝22% 混ぜた色
 *  （暗い地のテンプレで白い表が浮かないように）。lt1 と dk1 の比が 4.5:1 未満なら本文行は従来の色。 */
export function tableHeaderColors(theme: Readonly<Record<string, string>> | undefined): TableHeaderColors {
  const fill = theme?.accent1;
  if (!fill) return { fill: HEADER_FILL, text: HEADER_TEXT };
  const lt1 = theme.lt1 ?? "FFFFFF";
  const dk1 = theme.dk1 ?? "000000";
  const useLt = contrast(fill, lt1) >= 4.5 || contrast(fill, lt1) >= contrast(fill, dk1);
  const head: TableHeaderColors = { fill, text: useLt ? lt1 : dk1, fillScheme: "accent1", textScheme: useLt ? "lt1" : "dk1" };
  if (!theme.lt1 || !theme.dk1 || contrast(lt1, dk1) < 4.5) return head;
  return { ...head, body: { fill: lt1, text: dk1, band: mix(lt1, dk1, 0.06), border: mix(lt1, dk1, 0.22), fillScheme: "lt1", textScheme: "dk1" } };
}
