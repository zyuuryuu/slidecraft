/**
 * pptx-structure-view.ts — #830 の 1: PPTX golden の「読める相方」。
 *
 * PPTX golden は書き出した slide XML の sha256 を固定するので、落ちても「指紋が違う」としか分からない。
 * 同じ出力をこのビュー（図形 1 つ 1 行：種類・id・名前・位置と大きさ〔inch〕・文字サイズ・文字）にして
 * スナップショットに並べて置くと、変わったときは vitest の行差分で「s3 #2[title] @0.5,0.3 → @0.5,0.5」
 * のように読める。判定の本体は sha のまま（このビューは丸め〔0.01in〕と文字の切り詰めがあるので、
 * sha だけが落ちることはあり得る。逆は無い）。sha より先に expect すること（1 テスト内で先に落ちた
 * expect しか報告されないため）。
 *
 * 読み取りは開発用ツール scripts/visual-check（#825）の構造読み取りをそのまま使う（第 2 の実装を作らない）。
 */
import { extractDeck } from "../scripts/visual-check/lib/pptx-structure.mjs";
import { formatDeck } from "../scripts/visual-check/lib/pptx-checks.mjs";

/** @param slides 1-based slide numbers to include (default: all) — match what the sha golden covers. */
export function pptxStructureView(bytes: Uint8Array, slides?: number[]): string {
  const deck = extractDeck(bytes);
  const picked = slides ? { ...deck, slides: deck.slides.filter((s: { index: number }) => slides.includes(s.index)) } : deck;
  const view: string = formatDeck(picked, { textChars: 80 });
  // header keeps the deck's real slide count even when filtered
  return view.replace(/^deck ([\d.]+x[\d.]+in), \d+ slides/, `deck $1, ${deck.slides.length} slides`);
}
