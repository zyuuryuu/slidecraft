// @vitest-environment jsdom
/** page-font-976.test.tsx — #976: スライドのどの文字も、書体の指定か引き継ぎがあり、ブラウザの既定（明朝）に落ちない。 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { loadTemplate, autoSelectLayout } from "../src/engine/template-loader";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { buildCatalog } from "../src/engine/template-catalog";
import { pageFontFamily } from "../src/engine/cjk-class";
import { collectDeckText } from "../src/engine/deck-text-collect";
import { contrastRatio } from "../src/engine/layout-block-paint";
import { planFieldRescue } from "../src/engine/field-rescue";
import { expandGroups } from "../src/engine/group-binding";
import { parseMd } from "../src/engine/md-parser";

const FILE = resolve(__dirname, "fixtures/templates/技術報告_スタンダード水色_旧手作り_TemplateOnly.pptx");
const PNG = "![図の説明](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==)";
const MD = ["# 表紙", "# 変化\n\n<!-- before -->\n### 今\n- a\n\n<!-- after -->\n### 後\n- b", "# 表\n\n| 部門 | 実績 |\n|---|---|\n| 営業 | 1 |\n\nTakeaway: 結論\n\nSource: 総務省", `# 画像\n\n${PNG}`, "# コード\n\n```ts\nconst a = 1;\n```", "# 次\n\n- a"].join("\n\n---\n\n");

describe("#976 すべての文字に書体がある", () => {
  it.each([true, false])("exportMode=%s", async (exportMode) => {
    const tpl = await loadTemplate(readFileSync(FILE));
    const deck = parseMd(MD);
    const seen: string[] = [];
    deck.slides.forEach((slide, i) => {
      const layout = findSlideLayout(tpl, slide, autoSelectLayout(slide, i, deck.slides.length, buildCatalog(tpl)));
      const container = document.createElement("div");
      container.innerHTML = renderToStaticMarkup(<SlideCard slide={slide} slideIndex={i} totalSlides={deck.slides.length} layout={layout} masterBgColor={tpl.masterBgColor}
        masterStaticTexts={tpl.masterStaticTexts} themeColors={tpl.themeColors} themeFonts={tpl.themeFonts} scale={96} exportMode={exportMode} />);
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const text = walker.currentNode.textContent!.trim();
        if (!text) continue;
        seen.push(text);
        let el: Element | null = walker.currentNode.parentElement;
        while (el && el !== container && !(el as HTMLElement).style?.fontFamily && !el.getAttribute("font-family")) el = el.parentElement;
        expect(el === container ? `書体なし: ${text}` : "ok").toBe("ok");
        if (/^(Before|After|出典：|結論|図の説明)/.test(text)) expect(container.querySelector<HTMLElement>("div")!.style.fontFamily).toContain("Yu Gothic");
      }
      if (i === 4) expect(container.innerHTML).toContain("monospace");
    });
    expect(seen).toEqual(expect.arrayContaining(["Before", "After", "出典：総務省", "結論", "図の説明"]));
  });

  it("テーマが無くても総称の書体で終わる", () => {
    expect(pageFontFamily(undefined)).toMatch(/sans-serif$/);
  });

  it("HTML に埋め込む文字に「出典：」のラベルも含む", () => {
    expect(collectDeckText(parseMd(MD))).toContain("出典：");
  });

  it("Before/After の下の出典行は、見出しの帯の白でなく、すぐ上の本文の色で描く", async () => {
    const tpl = await loadTemplate(readFileSync(FILE));
    const deck = parseMd("# 表紙\n\n---\n\n# 変化\n\n<!-- before -->\n### 今\n- a\n\n<!-- after -->\n### 後\n- b\n\nSource: 業務調査\n\n---\n\n# 次\n\n- a");
    const slide = deck.slides[1];
    const layout = findSlideLayout(tpl, slide, autoSelectLayout(slide, 1, 3, buildCatalog(tpl)))!;
    const { note } = planFieldRescue(slide, layout, expandGroups(slide, layout));
    expect(contrastRatio(note!.color, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });
});
