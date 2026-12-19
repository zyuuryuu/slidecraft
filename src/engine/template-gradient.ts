/**
 * template-gradient.ts — 生成テンプレのグラデーション塗り（<a:gradFill>）を書く。純粋ロジック（R2）。
 *
 * PowerPoint 自身の機能（線形 <a:lin>・放射 <a:path path="circle">）だけを使い、プレビューは同じ XML を
 * ooxml-fill.ts の gradFillCss が CSS に直して再現する（2026-12-19 オーナー方針「パワポの機能でできることにして、
 * HTML エンジン側で再現する」）。
 */
import type { GradientDef, PaletteKey } from "./template-layout-library";

const HEX6 = /^[0-9A-Fa-f]{6}$/;
const pct1000 = (v: number) => Math.round(v * 1000);

/** 停止色: 6 桁の 16 進ならそのまま、そうでなければパレットのキー。 */
export function gradientColor(c: PaletteKey | string, palette: Readonly<Record<PaletteKey, string>>): string {
  if (HEX6.test(c)) return c.toUpperCase();
  const v = palette[c as PaletteKey];
  if (!v) throw new Error(`gradient: unknown colour "${c}"`);
  return v;
}

/** <a:gradFill> の XML。停止は pos の昇順で 2 つ以上。 */
export function gradFillXml(g: GradientDef, palette: Readonly<Record<PaletteKey, string>>): string {
  if (g.stops.length < 2) throw new Error("gradient: needs at least 2 stops");
  const gs = [...g.stops]
    .sort((a, b) => a.pos - b.pos)
    .map((s) => `<a:gs pos="${pct1000(s.pos)}"><a:srgbClr val="${gradientColor(s.color, palette)}"/></a:gs>`)
    .join("");
  const shade = g.radial
    ? `<a:path path="circle"><a:fillToRect l="${pct1000(g.radial.cx * 100)}" t="${pct1000(g.radial.cy * 100)}" r="${pct1000(100 - g.radial.cx * 100)}" b="${pct1000(100 - g.radial.cy * 100)}"/></a:path>`
    : `<a:lin ang="${Math.round((g.angle ?? 90) * 60000)}" scaled="0"/>`;
  return `<a:gradFill rotWithShape="1"><a:gsLst>${gs}</a:gsLst>${shade}</a:gradFill>`;
}
