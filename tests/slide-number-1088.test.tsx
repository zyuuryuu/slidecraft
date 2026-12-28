/**
 * slide-number-1088.test.tsx — #1088: the page number reaches the PPTX, the preview, HTML, PDF and PNG.
 *  - a slide whose layout has a number box carries a `type="sldNum"` box with a slidenum FIELD (PowerPoint shows nothing
 *    for a box on the layout alone, and only a field follows a slide that is moved);
 *  - covers and layouts without the box have none;
 *  - the PPTX and the drawn slide show the same number (one judgment, slide-number.ts).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { generatePptx } from "../src/engine/placeholder-filler";
import { loadTemplate, type PlaceholderInfo, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { parseMd } from "../src/engine/md-parser";
import { isSlideNumberBox, slideNumberContent, slideNumberFor, slideNumberShapeXml } from "../src/engine/slide-number";
import { createSession, newProject } from "../src/mcp/session";
import { preparedDeck, renderSlideBody } from "../src/mcp/slide-raster";

const bytes = (p: string) => new Uint8Array(readFileSync(resolve(__dirname, "..", p)));
const PITCH = "public/templates/slide/セールスピッチ_Pitch_TemplateOnly.pptx";
const NO_BOX = "tests/fixtures/templates/Dirty_AllBody_TemplateOnly.pptx";
const MD = "# 表紙\n> 副題\n\n---\n\n# 現状\n\n- 項目 A\n- 項目 B\n\n---\n\n# 計画\n\n- 項目 C\n- 項目 D";

async function slideXmls(template: TemplateData, md = MD): Promise<string[]> {
  const zip = await JSZip.loadAsync(await generatePptx(parseMd(md), template));
  const n = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).length;
  return Promise.all(Array.from({ length: n }, (_, i) => zip.file(`ppt/slides/slide${i + 1}.xml`)!.async("string")));
}
/** The number in each sldNum box of a slide, read from its slidenum field. */
function numbersIn(xml: string): string[] {
  return [...xml.matchAll(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?<\/p:sp>/g)].map((m) => m[0]).filter((sp) => /<p:ph\b[^>]*type="sldNum"/.test(sp))
    .map((sp) => sp.match(/<a:fld\b[^>]*type="slidenum"[^>]*>[\s\S]*?<a:t>([^<]*)<\/a:t>/)?.[1] ?? "no field");
}
/** The same slides as the preview / HTML / PDF / PNG draw them, and without their numbers. */
async function drawn(path: string, md = MD) {
  const s = createSession(null);
  await newProject(s, bytes(path), md);
  const p = preparedDeck(s);
  return p.prepared.slides.map((_, i) => ({ html: renderSlideBody(p, i), plain: renderSlideBody(p, i, false) }));
}

describe("#1088 page numbers", () => {
  it("PPTX: every slide but the cover has one slidenum field in the layout's number box", async () => {
    const xmls = await slideXmls(await loadTemplate(bytes(PITCH)));
    expect(xmls.map(numbersIn)).toEqual([[], ["2"], ["3"]]);
    // Shape ids stay unique within a slide (PowerPoint repairs the file otherwise).
    for (const x of xmls) {
      const ids = [...x.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("preview, HTML, PDF and PNG draw the same numbers, and nothing on the cover", async () => {
    const slides = await drawn(PITCH);
    expect(slides[0].html).toBe(slides[0].plain);
    expect(slides[1].html).not.toBe(slides[1].plain);
    const added = (s: { html: string; plain: string }) => {
      let a = 0;
      while (s.html[a] === s.plain[a]) a++;
      return s.html.slice(a, a + s.html.length - s.plain.length).replace(/<[^>]*>?/g, " ").replace(/^[^>]*>/, " ").trim();
    };
    expect(slides.slice(1).map(added)).toEqual(["2", "3"]);
  });

  it("a layout without the box gets no number", async () => {
    const xmls = await slideXmls(await loadTemplate(bytes(NO_BOX)));
    expect(xmls.flatMap(numbersIn)).toEqual([]);
    for (const s of await drawn(NO_BOX)) expect(s.html).toBe(s.plain);
  });

  it("counts from the template's own first number", async () => {
    const t = await loadTemplate(bytes(PITCH));
    const from0 = { ...t, presentationXml: t.presentationXml.replace(/<p:presentation\b/, '<p:presentation firstSlideNum="0"') };
    expect((await slideXmls(from0)).map(numbersIn)).toEqual([[], ["1"], ["2"]]);
    expect(slideNumberFor(null, buildCatalog(t), "x", 1)).toBeNull();
  });

  it("keeps the text the template puts around the number, in the PPTX and in the preview", async () => {
    const t = await loadTemplate(bytes(PITCH));
    const box = t.layouts.flatMap((l) => l.placeholders).find(isSlideNumberBox)!;
    const para = '<a:p><a:r><a:t>- </a:t></a:r><a:fld id="{0}" type="slidenum"><a:rPr/><a:t>‹#›</a:t></a:fld><a:r><a:t> -</a:t></a:r></a:p>';
    const ph: PlaceholderInfo = { ...box, shapeXml: box.shapeXml.replace(/<a:p>[\s\S]*<\/a:p>/, para) };
    expect(slideNumberShapeXml(ph, 7)).toContain("<a:t>- </a:t>");
    expect(numbersIn(slideNumberShapeXml(ph, 7))).toEqual(["7"]);
    expect(slideNumberContent(ph, 7).paragraphs.map((p) => p.segments.map((s) => s.text).join(""))).toEqual(["- 7 -"]);
  });
});
