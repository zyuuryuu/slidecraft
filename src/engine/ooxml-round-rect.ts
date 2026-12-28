/**
 * ooxml-round-rect.ts — 角丸の四角（roundRect）の角の半径と、OOXML の調整値 adj の行き来（#1028）。
 *
 * adj は短い辺に対する割合（10 万分率）で、上限は半分の 50000、書かないと 16667。書き出し（template-writer）と
 * プレビューの読み戻し（template-loader）が同じ式を使う（R8）。純粋（R2）。
 */
const DEFAULT_ADJ = 16667;
const MAX_ADJ = 50000;

/** 半径（inch）を持つ `<a:avLst>`。 */
export function roundRectAdjXml(radius: number, w: number, h: number): string {
  const adj = Math.min(MAX_ADJ, Math.round((radius / Math.min(w, h)) * 100000));
  return `<a:avLst><a:gd name="adj" fmla="val ${adj}"/></a:avLst>`;
}

/** 図形の調整値 adj（10 万分率）。書かれていなければ undefined。 */
export function presetAdj(spPr: string): number | undefined {
  const geom = spPr.match(/<a:prstGeom\b[\s\S]*?<\/a:prstGeom>/)?.[0] ?? "";
  const val = geom.match(/<a:gd\b(?=[^>]*\bname="adj")[^>]*\bfmla="val (-?\d+)"/)?.[1];
  return val === undefined ? undefined : Number(val);
}

/** roundRect の spPr から半径（inch）を読む。 */
export function roundRectRadius(spPr: string, w: number, h: number): number {
  const adj = Math.max(0, Math.min(MAX_ADJ, presetAdj(spPr) ?? DEFAULT_ADJ));
  return (Math.min(w, h) * adj) / 100000;
}
