/** table-font-969.test.tsx — #969: 表の文字も、本文と同じテンプレートの本文書体で描く（PPTX の表はテーマの本文書体に従う）。 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { loadTemplate, autoSelectLayout, findLayout } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { parseMd } from "../src/engine/md-parser";
import { tableGraphicFrameXml } from "../src/engine/table-ooxml";

const DIR = resolve(__dirname, "../public/templates/slide");
const deck = parseMd("# 表紙\n\n---\n\n# 売上\n\n- 本文の文\n\n| 部門 | 実績 |\n|---|---|\n| 営業 | `112` |\n\n---\n\n# 次\n\n- a");
const family = (style: string | undefined) => /font-family:([^;"]*)/.exec(style ?? "")?.[1];

describe("#969 表の書体", () => {
  it.each(readdirSync(DIR).filter((f) => f.endsWith(".pptx")))("%s: 表と本文の font-family が同じ", async (f) => {
    const tpl = await loadTemplate(readFileSync(resolve(DIR, f)));
    const slide = deck.slides[1];
    const layout = findLayout(tpl, autoSelectLayout(slide, 1, 3, buildCatalog(tpl)))!;
    const render = (exportMode: boolean) => renderToStaticMarkup(
      <SlideCard slide={slide} slideIndex={1} totalSlides={3} layout={layout} masterBgColor={tpl.masterBgColor} themeColors={tpl.themeColors} themeFonts={tpl.themeFonts} scale={96} exportMode={exportMode} />);
    for (const mode of [true, false]) {
      const html = render(mode);
      const table = family(/<table[^>]*style="([^"]*)"/.exec(html)?.[1]);
      const before = html.slice(0, html.indexOf("本文の文"));
      const body = [...before.matchAll(/font-family:([^;"]*)/g)].at(-1)?.[1];
      expect(table).toBeTruthy();
      expect(table).toBe(body);
    }
  });
  it("PPTX の表は書体の名前を直に書かず、テーマの本文書体を参照する（プレビューが合わせる相手）", () => {
    const xml = tableGraphicFrameXml([["部門"], ["営業"]], true, { x: 1, y: 1, w: 5, h: 2 }, 5);
    expect(new Set([...xml.matchAll(/<a:(?:latin|ea|cs) typeface="([^"]*)"/g)].map((m) => m[1]))).toEqual(new Set(["+mn-lt", "+mn-ea"]));
  });
});
