/** printed-page.ts — the page size of a printable slide document: written into its CSS, and read back by the PNG export,
 *  which gets only the HTML (#1087). Pure (R2). */

/** A page never ends inside its slide: a slide taller than its page would spill onto a blank one. */
const pagePx = (stage: number): number => Math.ceil(stage - 0.01);

export const pageRule = (stageW: number, stageH: number): string => `@page{size:${pagePx(stageW)}px ${pagePx(stageH)}px;margin:0}`;

/** The size (px) the document states, or null when it states none. */
export function printedPageSize(html: string): { w: number; h: number } | null {
  const m = html.match(/@page\{size:(\d+)px (\d+)px;margin:0\}/);
  return m && { w: Number(m[1]), h: Number(m[2]) };
}
