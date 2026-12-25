/**
 * step-badge.ts — 手順の番号つき矢印（#975）の形と塗り。レイアウトの番号の枠（StepNumberN）はただの文字枠で、
 * 矢印の形と塗りはスライド側の図形に書く。
 *
 * レイアウトの枠に形か塗りを書くと、LibreOffice はレイアウトの枠そのものもスライドに描き、位置を下げたスライドで
 * 番号や矢印が二重に見える（実測）。どちらも無ければ描かない。色はテーマ色で書くので、PowerPoint で配色を替えると一緒に変わる。
 * プレビュー（badge）と書き出し（withBadgeFill）は同じ定数を読む（R8）。純粋（R2）。
 */
const PRST = "homePlate";
const FILL = "accent1";
const TEXT = "lt1";

export interface StepBadge {
  prst: string;
  fill: string; // hex
  text: string; // hex
}

/** 手順の番号の枠なら矢印の見た目を返す（SlideCraft 製テンプレの枠にだけ使う。呼び出しは loader）。 */
export function stepBadgeOf(name: string, theme: Record<string, string>): StepBadge | undefined {
  return /^StepNumber\d+$/.test(name) && theme[FILL] && theme[TEXT] ? { prst: PRST, fill: theme[FILL], text: theme[TEXT] } : undefined;
}

const solid = (c: string) => `<a:solidFill><a:schemeClr val="${c}"/></a:solidFill>`;

/** スライドの図形に形・塗り・番号の色を書く。番号の文字は group-binding が作る書式なしの 1 語だけ。 */
export function withBadgeFill(shapeXml: string): string {
  return shapeXml
    .replace("</p:spPr>", `<a:prstGeom prst="${PRST}"><a:avLst/></a:prstGeom>${solid(FILL)}</p:spPr>`)
    .replace(/<a:r><a:t>/g, `<a:r><a:rPr lang="ja-JP">${solid(TEXT)}</a:rPr><a:t>`);
}
