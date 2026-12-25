/**
 * table-preview-row-height.test.tsx — the preview's native table was drawn at its CONTENT height (a <table>
 * with no row heights, top of the box), while the PPTX export gives every row a floor of box height ÷ rows
 * (`<a:tr h>`), so PowerPoint fills the whole box. A 4-row table took ~20% of the box on screen and 100%
 * in PowerPoint. The preview's row floor must be the SAME value table-ooxml writes (tableFit, R8; a table with room to spare is capped, #949);
 * a row with more text still grows in both. PPTX output stays byte-identical. Written before the fix (R3).
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { loadTemplate, findLayout, type TemplateData } from "../src/engine/template-loader";
import { bodyPlaceholders } from "../src/engine/visual-placement";
import { tableFit } from "../src/engine/table-layout";
import { tableGraphicFrameXml } from "../src/engine/table-ooxml";
import type { SlideIR } from "../src/engine/slide-schema";

const TPL_PATH = resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx");
const LAYOUT_NAME = "Table.1Table.Single+1Source";
const SCALE = 96;
const ROWS = [["項目", "現状"], ["売上", "1.2 億"], ["利益率", "8%"], ["顧客数", "320"]];

describe("preview table rows use the export's row floor (agreement, R8)", () => {
  let tpl: TemplateData;
  beforeAll(async () => {
    tpl = await loadTemplate(readFileSync(TPL_PATH));
  });

  it("each <tr> gets height = tableFit's row floor in px, the value <a:tr h> carries", () => {
    const layout = findLayout(tpl, LAYOUT_NAME)!;
    const box = bodyPlaceholders(layout.placeholders)[0].style;
    const slide = { layout: LAYOUT_NAME, placeholders: [], table: { rows: ROWS, header: true, placeholderIdx: "1" } } as unknown as SlideIR;
    const html = renderToStaticMarkup(
      <SlideCard slide={slide} slideIndex={0} totalSlides={1} layout={layout} masterBgColor={tpl.masterBgColor} scale={SCALE} exportMode />,
    );
    const floor = tableFit(ROWS, box).floorEmu;
    const xml = tableGraphicFrameXml(ROWS, true, box, 2);
    expect((xml.match(/<a:tr h="(\d+)">/g) ?? []).every((t) => t === `<a:tr h="${floor}">`)).toBe(true);
    const trs = html.match(/<tr style="height:([\d.]+)px">/g) ?? [];
    expect(trs).toHaveLength(ROWS.length);
    expect(trs[0]).toBe(`<tr style="height:${(floor / 914400) * SCALE}px">`);
  });
});
