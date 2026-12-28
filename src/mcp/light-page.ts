/**
 * light-page.ts — ADR-0051 stage 3: get_slide_html / get_deck_html for a model. ~97% of such a page is embedded fonts (one
 * slide ~210,000 characters with them, ~8,000 without), and a photo is as bad. Both are left out and the page says so
 * itself; `full:true` gives the self-contained page that get_slide_image shoots. The markup is the same (R8): this only
 * cuts from the finished page.
 */
const FONT_FACE = /@font-face\{[^}]*\}/g;
/** A data: image longer than this is a picture of the author's, not an icon of the drawing. */
const IMAGE_MAX = 20_000;
const DATA_IMAGE = /data:image\/[a-z0-9.+-]+(?:;[a-z0-9=-]+)*,[^"')\s]+/gi;
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
/** One contact sheet stays under this many characters (Claude Code cuts a tool result at 25,000 tokens). */
export const SHEET_MAX = 45_000;

export function lightPage(html: string): string {
  let images = 0;
  const cut = html.replace(FONT_FACE, "").replace(DATA_IMAGE, (uri) => (uri.length > IMAGE_MAX ? (images++, BLANK) : uri));
  const left = [...(html.includes("@font-face") ? ["書体"] : []), ...(images ? [`大きな画像 ${images} 個（透明にした）`] : [])];
  return left.length ? cut.replace("<head>", `<head><!-- 省いたもの: ${left.join("・")}。full:true で入る。書体の無い環境では改行の位置が変わることがある -->`) : cut;
}

/** As many slides as fit under SHEET_MAX (at least one); the caller's truncated / nextStart say where to go on. A number of
 *  slides the AI asked for is kept. */
export function lightSheet<M extends { count: number }>(draw: (maxSlides?: number) => { html: string; meta: M }, asked: boolean): { html: string; meta: M } {
  let { html, meta } = draw();
  html = lightPage(html);
  while (!asked && html.length > SHEET_MAX && meta.count > 1) {
    const fewer = Math.max(1, Math.min(meta.count - 1, Math.floor((meta.count * SHEET_MAX) / html.length)));
    ({ html, meta } = draw(fewer));
    html = lightPage(html);
  }
  return { html, meta };
}
