/**
 * template-gradient-contrast.test.ts — 地や面をグラデーションにしても文字が読める（2026-12-19「背景をプロっぽく」）。
 *
 * 単色のときは「文字色と地の色」の 1 組で済んだ比が、グラデーションでは地の上の位置で変わる。読み戻しの単色
 * （layout.background＝最初の停止色）だけを見ると、明るい側に寄った文字の読めなさを見逃す。そこで生成する全
 * プリセットの全レイアウトについて、各文字枠の中心の下にある塗り（最前面の装飾、無ければ地）の**すべての
 * 停止色**に対して比を測る。基準は WCAG: 24pt 以上（太字は 18.66pt 以上）は 3:1、それ未満は 4.5:1。
 */
import { mix } from "../src/engine/table-colors";
import { describe, it, expect } from "vitest";
import { presetToSpec } from "../src/engine/template-presets";
import { gradientColor } from "../src/engine/template-gradient";
import type { LayoutDef, LayoutPhDef } from "../src/engine/template-layout-library";
import { PRESET_ARTIFACTS } from "../scripts/gen-preset-templates";

const lum = (hex: string) => {
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

type Palette = Parameters<typeof gradientColor>[1];

/** 文字枠の中心の下にある塗りの色（グラデーションなら全停止色）。装飾は後ろほど前面。 */
function fillsUnder(l: LayoutDef, p: LayoutPhDef, palette: Palette): string[] {
  const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
  const hit = [...(l.decos ?? [])].reverse().find((d) => {
    if (d.shape === "ellipse") { const rx = d.w / 2, ry = d.h / 2; return ((cx - d.x - rx) / rx) ** 2 + ((cy - d.y - ry) / ry) ** 2 <= 1; }
    if (d.shape) return false; // 多角形は表紙の斜めの面など文字の外にだけ置く（ここでは数えない）
    return cx >= d.x && cx <= d.x + d.w && cy >= d.y && cy <= d.y + d.h;
  });
  const g = hit ? hit.gradient : l.bgGradient;
  if (g) return g.stops.map((s) => gradientColor(s.color, palette));
  if (hit?.tint !== undefined) return [mix(palette.canvas, palette[hit.color], hit.tint)]; // 淡い面（template-finish）は混ぜた色で塗る
  return [palette[hit ? hit.color : (l.bg ?? (l.family === "dark" ? "background" : "canvas"))]];
}

describe("グラデーションの地・面の上でも文字の比が基準以上（生成する全プリセット）", () => {
  for (const { preset } of PRESET_ARTIFACTS) {
    it(preset.name, () => {
      const spec = presetToSpec(preset);
      const bad: string[] = [];
      for (const l of spec.layouts) {
        for (const p of l.placeholders) {
          if (p.type === "pic" || p.type === "sldNum") continue;
          const min = p.fontSize >= 24 || (p.bold && p.fontSize >= 18.66) ? 3 : 4.5;
          if (p.badge && ratio(spec.palette.canvas, spec.palette.accent) < min) bad.push(`${l.name} ${p.name}: 矢印の上の番号`); // #975: スライドでは accent の矢印に canvas の文字
          for (const bg of fillsUnder(l, p, spec.palette)) {
            const r = ratio(spec.palette[p.color], bg);
            if (r < min) bad.push(`${l.name} ${p.name} ${spec.palette[p.color]} on ${bg} = ${r.toFixed(2)} < ${min}`);
          }
        }
      }
      expect(bad).toEqual([]);
    });
  }
});
