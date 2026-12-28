/**
 * template-panels.ts — 中身に合わせて伸ばせる面（panel-fit）を、テンプレートの XML で見分ける印。純粋（R2）。
 * 書く側（template-writer）と読む側（template-loader）が同じ名前を使う（R8）。
 */
import type { DecoRect } from "./template-loader";

/** 図形の名前（後ろに番号が続く）。 */
export const PANEL_NAME = "Panel";

const SHAPE = /<p:sp>(?:(?!<\/p:sp>)[\s\S])*?<\/p:sp>/g;
const NAMED = new RegExp(`<p:cNvPr id="\\d+" name="${PANEL_NAME}\\d+"`);
const EMU_PER_IN = 914400;

/** レイアウトの XML で面の名前を持つ図形の飾りに、その図形の XML を付ける。 */
export function markPanels(decorations: readonly DecoRect[], layoutXml: string): void {
  for (const sp of layoutXml.match(SHAPE) ?? []) {
    if (!NAMED.test(sp)) continue;
    const at = /<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/.exec(sp)?.slice(1).map((v) => Number(v) / EMU_PER_IN);
    const deco = at && decorations.find((d) => !d.panelXml && [d.x, d.y, d.w, d.h].every((v, i) => Math.abs(v - at[i]) < 1e-3));
    if (deco) deco.panelXml = sp;
  }
}
