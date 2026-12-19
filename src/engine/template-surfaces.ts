/**
 * template-surfaces.ts — プリセットの「面」のグラデーション（2026-12-19 オーナー依頼「背景をもっとプロっぽく」）。
 * 純粋ロジック（R2）。
 *
 * 面の種類ごとに 1 つのグラデーションを決め、全レイアウトに同じ規則で掛ける（レイアウトごとに書かない）:
 *  - dark / light / accent: 地（<p:bg>）。レイアウトの地の色キー（bg、無ければ family の既定）で選ぶ。
 *  - panel: デザインの型 sidebar の左の色帯。card: デザインの型 card の本文カード（template-chrome が kind を付ける）。
 * 全面画像（Image.*）の地は画像に覆われ、キャプションの帯（#715）が地の単色を読むので掛けない。
 */
import type { GradientDef, LayoutDef } from "./template-layout-library";

export interface PresetSurfaces {
  dark?: GradientDef; // 地＝background（表紙・章扉・締め）
  content?: GradientDef; // 本文（family light）なのに地＝background の型（card）の地。省略時は dark
  light?: GradientDef; // 地＝canvas（本文）
  accent?: GradientDef; // 地＝accent（色面の章扉など）
  panel?: GradientDef;
  card?: GradientDef;
}

export function applySurfaces(def: LayoutDef, s: PresetSurfaces | undefined): LayoutDef {
  if (!s || def.name.startsWith("Image.")) return def;
  const key = def.bg ?? (def.family === "dark" ? "background" : "canvas");
  const dark = def.family === "light" ? (s.content ?? s.dark) : s.dark;
  const bgGradient = def.bgGradient ?? (key === "background" ? dark : key === "canvas" ? s.light : key === "accent" ? s.accent : undefined);
  const decos = def.decos?.map((d) => {
    const g = d.kind === "panel" ? s.panel : d.kind === "card" ? s.card : undefined;
    return g && !d.gradient ? { ...d, gradient: g } : d;
  });
  return { ...def, ...(bgGradient ? { bgGradient } : {}), ...(decos ? { decos } : {}) };
}
