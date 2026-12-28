/**
 * dense-text.ts — 1 枚に入りきらない本文を、テンプレートが持つ 1 つ下の段の文字の大きさで組む。純粋（R2）。
 *
 * 文字の大きさはページごとに変えないのが原則（#977）で、少しはみ出すたびに 1pt ずつ縮めることはしない。使うのは、同じ
 * テンプレートの箇条書きの 2 段目・3 段目に使われている大きさだけ。資料に出てくる大きさの種類が増えないので、ほかのページと
 * 並べても統一感が残る。いちばん下の段でも入らない分は、
 * その大きさのまま診断（body-overflow）が知らせる。原稿の 1 枚は 1 枚のままで、勝手に割らない。
 */
import type { PlaceholderInfo, PlaceholderStyle } from "./template-loader";
import { withTextSizes } from "./body-split";

/** これより小さい本文は、配っても投影しても読みにくい。 */
const MIN_PT = 12;
/** もとの大きさのこの割合より小さくはしない（題名や図の文字との釣り合いが崩れる）。 */
const MIN_SHARE = 0.67;
const MIN_LEVEL_PT = 11;

type Sizes = Pick<PlaceholderStyle, "fontSize" | "levelFontSizes">;

/** `style` を 1 段ずつ下げた体裁（近い順）。下の段の大きさが無い・小さすぎるときは空。 */
export function denseStyles<S extends Sizes>(style: S): S[] {
  const levels = (style.levelFontSizes ?? []).filter((n): n is number => !!n);
  const all = [style.fontSize, ...levels];
  return levels.flatMap((pt, i) => {
    if (pt >= all[i] || pt < MIN_PT || pt < style.fontSize * MIN_SHARE) return [];
    const below = all.slice(i + 2);
    const last = below[below.length - 1] ?? pt * 0.9;
    const sizes = [0, 1, 2].map((k) => Math.max(Math.min(MIN_LEVEL_PT, pt), below[k] ?? last));
    return [{ ...style, fontSize: pt, levelFontSizes: sizes }];
  });
}

/** 本文の枠を、その大きさで描く枠にする。大きさは枠そのものに書く（レイアウトの大きさは変えない）。 */
export function withDenseText(ph: PlaceholderInfo, sizes: Sizes): PlaceholderInfo {
  return { ...ph, style: { ...ph.style, fontSize: sizes.fontSize, levelFontSizes: sizes.levelFontSizes }, shapeXml: withTextSizes(ph.shapeXml, sizes, !ph.ownStyle), ownStyle: true };
}
