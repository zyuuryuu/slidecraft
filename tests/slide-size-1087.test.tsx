/**
 * slide-size-1087.test.tsx — #1087: a template that is not 16:9 keeps its shape in the preview, HTML, PDF and PNG.
 *  - the page every output is sized to equals the PPTX's `sldSz`;
 *  - an object is as far from the page's edges as in the PPTX, in inches (boxes and figures alike);
 *  - a 16:9 template gets no frame and no other size (its markup is held by the existing goldens).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { generatePptx } from "../src/engine/placeholder-filler";
import { printedPageSize } from "../src/engine/printed-page";
import { loadTemplate } from "../src/engine/template-loader";
import { renderDeckToHtml } from "../src/components/deck-html-export";
import { createSession, newProject, type Session } from "../src/mcp/session";
import { renderPrintHtml } from "../src/mcp/pdf-export";
import { pngSize } from "../src/mcp/pdf-print";
import { planDeckSheet, preparedDeck, rasterSize, renderSlideBody, renderSlideHtml, RASTER_H, RASTER_W } from "../src/mcp/slide-raster";

const fixture = (name: string) => new Uint8Array(readFileSync(resolve(__dirname, "fixtures/templates", name)));
const LEGACY43 = fixture("Dirty_Legacy43_TemplateOnly.pptx");
const WIDE = fixture("Midnight_Executive_30_TemplateOnly.pptx");
const MD = "# 表紙\n\n---\n\n# 現状\n\n- 項目 A\n- 項目 B\n\n---\n\n# 流れ\n\n```mermaid\nflowchart TB\n  A[受注] --> B[出荷]\n```";

/** The same template on a page of another size (EMU). */
async function resized(bytes: Uint8Array, cx: number, cy: number): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file("ppt/presentation.xml")!.async("string");
  zip.file("ppt/presentation.xml", xml.replace(/<p:sldSz[^>]*\/>/, `<p:sldSz cx="${cx}" cy="${cy}"/>`));
  return zip.generateAsync({ type: "uint8array" });
}
async function session(bytes: Uint8Array): Promise<Session> {
  const s = createSession(null);
  await newProject(s, bytes, MD);
  return s;
}
/** Page width / height of the exported PPTX. */
async function pptxPage(s: Session): Promise<{ w: number; h: number }> {
  const zip = await JSZip.loadAsync(await generatePptx(s.deck!, s.template!));
  const m = (await zip.file("ppt/presentation.xml")!.async("string")).match(/<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/)!;
  return { w: Number(m[1]) / 914400, h: Number(m[2]) / 914400 };
}

describe("#1087 a slide that is not 16:9", () => {
  it.each([
    ["4:3", () => Promise.resolve(LEGACY43)],
    ["A4 portrait", () => resized(LEGACY43, 6858000, 9906000)],
  ])("%s: PDF, HTML and PNG pages have the PPTX's size", async (_, bytes) => {
    const s = await session(await bytes());
    const page = await pptxPage(s);
    expect(page.w / page.h).toBeLessThan(1.5);
    const html = renderPrintHtml(s, {});
    expect(printedPageSize(html)).toEqual({ w: Math.ceil(page.w * 96 - 0.01), h: Math.ceil(page.h * 96 - 0.01) });
    expect(printedPageSize(await renderDeckToHtml(s.deck!, s.template!))).toEqual(printedPageSize(html));
    const png = pngSize(html);
    expect(png.width / png.height).toBeCloseTo(page.w / page.h, 2);
    // The pictures for the AI: the same shape, and no more pixels than the 16:9 picture.
    const shot = rasterSize(s.template!.slideSize);
    expect(shot.width / shot.height).toBeCloseTo(page.w / page.h, 2);
    expect(shot.width * shot.height).toBeLessThanOrEqual(RASTER_W * RASTER_H);
    const cell = planDeckSheet(3, {}, s.template!.slideSize);
    expect(cell.cellW / cell.cellH).toBeCloseTo(page.w / page.h, 1);
  });

  it("boxes and figures stand where the PPTX puts them, in inches", async () => {
    const s = await session(LEGACY43);
    const p = preparedDeck(s);
    const body = renderSlideBody(p, 2);
    const root = body.match(/^<div style="width:([\d.]+)px;height:([\d.]+)px/)!;
    const frame = body.match(/data-slide-frame="" style="position:absolute;left:0;top:0;width:([\d.]+)%;height:([\d.]+)%"/)!;
    // The canvas everything inside is placed on is 13.33×7.5in at the card's own scale (96 px per inch).
    expect((Number(root[1]) * Number(frame[1])) / 100 / 96).toBeCloseTo(13.33, 3);
    expect((Number(root[2]) * Number(frame[2])) / 100 / 96).toBeCloseTo(7.5, 3);
    expect(body.indexOf("受注")).toBeGreaterThan(body.indexOf("data-slide-frame"));
    expect(body).toContain("svg{overflow:visible}");
  });

  it("a 16:9 template is untouched: no size, no frame, the same pages", async () => {
    expect((await loadTemplate(WIDE)).slideSize).toBeUndefined();
    const s = await session(WIDE);
    expect(renderSlideHtml(s, 1, {})).not.toContain("data-slide-frame");
    expect(printedPageSize(renderPrintHtml(s, {}))).toEqual({ w: 1280, h: 720 });
    expect(pngSize(renderPrintHtml(s, {}))).toEqual({ width: 1920, height: 1080 });
    expect(rasterSize(undefined)).toEqual({ width: RASTER_W, height: RASTER_H });
  });
});
