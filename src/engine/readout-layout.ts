/**
 * readout-layout.ts — スライド 1 枚だけを Markdown に読み出すときに持たせるレイアウト名（#1020）。Pure（R2）。
 *
 * 1 枚だけの Markdown は、枚数と位置の情報を失う。auto のまま読み書きすると「先頭のスライドは表紙」の規則に
 * かかるので、書き出しと同じ解決（autoSelectLayout）の結果に固定して読み出す。テンプレに無い固定は、
 * 実際に使われるレイアウトに落ちる（#435）。
 *
 * ただし、著者がレイアウトを指定していない章扉（`<!-- section -->`）は auto のまま読み出す。章一覧と副題は、
 * auto の章扉にだけ書き出しのとき入る（deck-sections.materializeDerivedSlides）。固定して読み出すと、そのまま
 * 書き戻しただけで両方が出力から消える。章扉は表紙の規則にかからないので、auto で困ることも無い。
 */
import type { SlideIR } from "./slide-schema";
import type { LayoutCatalog } from "./template-catalog";
import { autoSelectLayout } from "./template-loader";
import { isSectionDivider } from "./deck-sections";

export function readoutLayout(slide: SlideIR, slideIndex: number, totalSlides: number, catalog?: LayoutCatalog): string {
  return isSectionDivider(slide) && slide.layout === "auto" ? "auto" : autoSelectLayout(slide, slideIndex, totalSlides, catalog);
}
