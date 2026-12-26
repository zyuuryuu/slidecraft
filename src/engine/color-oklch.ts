/**
 * color-oklch.ts — sRGB の hex と OKLCH（見た目の明るさ L・鮮やかさ C・色相 H）の変換（#860・純粋ロジック R2）。
 *
 * HSL ではなく OKLCH を使うのは、同じ L の色が色相に依らず同じ明るさに見えるため（青を黄に替えても、
 * グラデーションの明暗の差が保たれる）。式は CSS Color 4 の OKLab 変換行列。
 */
export interface Oklch {
  l: number; // 0..1
  c: number; // 0..約0.32（sRGB の範囲）
  h: number; // 度 0..360
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function hexToOklch(hex: string): Oklch {
  const [r, g, b] = [0, 2, 4].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(a, bb),
    h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360,
  };
}

function toRgb({ l, c, h }: Oklch): number[] {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ];
}

/** OKLCH → hex（# なし・大文字）。画面で出せない鮮やかさは、明るさと色相を保って鮮やかさだけ落とす。 */
export function oklchToHex(color: Oklch): string {
  const l = Math.min(1, Math.max(0, color.l));
  const fits = (c: number) => toRgb({ l, c, h: color.h }).every((v) => v >= -0.0005 && v <= 1.0005);
  let c = Math.max(0, color.c);
  if (!fits(c)) {
    let [lo, hi] = [0, c];
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    c = lo;
  }
  return toRgb({ l, c, h: color.h })
    .map((v) => Math.round(toGamma(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

/** 2 つの色相の差（0..180 度）。 */
export const hueGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
