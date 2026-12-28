/**
 * template-spacing.ts — 本文の枠の行間と段落の前のあき（LayoutPhDef.spacing・#977）の OOXML。
 *
 * 割合（spcPct）で書くので、後から文字の大きさを変えても比が保たれる。枠（レイアウト）の lstStyle に段ごとに書き、
 * スライドは継承する。読み戻しは list-indent.parseLevelSpacing（プレビュー・溢れの見積もりが読む・R8）。純粋（R2）。
 */
import type { BodySpacing } from "./template-layout-library";
import { styledNestedLevels } from "./lststyle-level1";

/** `<a:lnSpc>` と `<a:spcBef>`。lvlNpPr の先頭に置く（規格順）。 */
export const spacingXml = (line: number, paragraph: number) =>
  `<a:lnSpc><a:spcPct val="${Math.round(line * 100000)}"/></a:lnSpc><a:spcBef><a:spcPct val="${Math.round(paragraph * 100000)}"/></a:spcBef>`;

/** 行間を持つ本文枠の lstStyle。`nested` は大きさも書く入れ子の段。空なら（大きさがマスターと同じ枠）行間だけを
 *  書き、大きさはマスターの変更が効くように継承に任せる。入れ子の段のあきは親の半分。 */
export function roomyLstStyle(s: BodySpacing, pPrAttrs: string, rPrAttrs: string, rPrChildren: string, nested: string): string {
  const inner = nested || [2, 3, 4, 5].map((n) => `<a:lvl${n}pPr>${spacingXml(s.line, s.paragraph / 2)}</a:lvl${n}pPr>`).join("");
  return `<a:lstStyle><a:lvl1pPr${pPrAttrs}>${spacingXml(s.line, s.paragraph)}<a:defRPr${rPrAttrs}>${rPrChildren}</a:defRPr></a:lvl1pPr>${styledNestedLevels(pPrAttrs, rPrAttrs, rPrChildren, inner)}</a:lstStyle>`;
}
