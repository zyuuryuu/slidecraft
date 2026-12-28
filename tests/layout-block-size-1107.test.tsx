/**
 * layout-block-size-1107.test.tsx — #1107: a ```layout block's text is capped where the template's body is very large
 * (28–32pt, the Office default), so its cards stay inside the box. Preview, export and diagnostics read one size (R8).
 */
import React from "react";
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { layoutBlockBasePt } from "../src/engine/layout-block-paint";
import { parseMd } from "../src/engine/md-parser";
import { buildCatalog } from "../src/engine/template-catalog";
import { autoSelectLayout, loadTemplate } from "../src/engine/template-loader";
import { bodyPlaceholders } from "../src/engine/visual-placement";
import * as S from "../src/mcp/session";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const bytesOf = (f: string) => new Uint8Array(readFileSync(resolve(DIR, f)));
const row = (h: string, p: string) => `<div style="flex:1; display:flex; gap:12px"><div style="width:210px; background:var(--accent1); padding:12px"><h2>${h}</h2></div><div style="flex:1; background:color-mix(in srgb, var(--accent1) 12%, white); padding:12px 24px"><h3>${p}</h3><p>クラウドが 52 億円から 80 億円に増えた</p></div></div>`;
const MD = `# 表紙\n\n---\n\n# 三つの成果\n\n\`\`\`layout\n<div style="flex:1; display:flex; flex-direction:column; gap:14px">\n${["+20%", "65 億円", "1.2%", "144 億円"].map((h) => row(h, "売上は 144 億円に伸びた")).join("\n")}\n</div>\n\`\`\`\n\n---\n\n# 次\n\n- 終わり`;

/** A bundled template with its 16pt body text made 32pt, as in the Office default template. */
async function largeBody(): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytesOf(FILES.find((f) => f.includes("技術報告"))!));
  for (const path of Object.keys(zip.files).filter((p) => /^ppt\/slide(Layouts|Masters)\/[^/]+\.xml$/.test(p))) {
    zip.file(path, (await zip.file(path)!.async("string")).replaceAll('sz="1600"', 'sz="3200"'));
  }
  return zip.generateAsync({ type: "uint8array" });
}

describe("#1107 layoutBlockBasePt", () => {
  it("caps a large body, in proportion to the slide height, and leaves the others alone", () => {
    expect(layoutBlockBasePt({ style: { fontSize: 32 } })).toBe(20);
    expect(layoutBlockBasePt({ style: { fontSize: 16 } })).toBe(16);
    expect(layoutBlockBasePt({ style: { fontSize: 32 }, slideSize: { h: 5.625 } })).toBe(15);
  });
  it.each(FILES)("%s: the size on the one-body layouts does not change", async (f) => {
    const t = await loadTemplate(bytesOf(f));
    const body = bodyPlaceholders(t.layouts.find((l) => l.name === "Content.1Body.Single")!.placeholders)[0];
    expect(layoutBlockBasePt(body)).toBe(body.style.fontSize);
  });
});

describe("#1107 a template with a 32pt body", () => {
  it("keeps the block inside its box, at one size in diagnostics, preview and export", async () => {
    const bytes = await largeBody();
    const t = await loadTemplate(bytes);
    const deck = parseMd(MD);
    const slide = deck.slides[1];
    const layout = findSlideLayout(t, slide, autoSelectLayout(slide, 1, 3, buildCatalog(t)))!;
    expect(bodyPlaceholders(layout.placeholders)[0].style.fontSize).toBe(32);
    expect(diagnoseDeck(deck, buildCatalog(t), t.layouts).filter((x) => x.id === "layout-block-fit")).toEqual([]);

    const html = renderToStaticMarkup(<SlideCard slide={slide} slideIndex={1} layout={layout} masterBgColor={t.masterBgColor} scale={96} isActive={false} onClick={() => {}} exportMode themeColors={t.themeColors} themeFonts={t.themeFonts} />);
    const session = S.createSession(null);
    await S.newProject(session, bytes, MD);
    const { bytes: out } = await S.exportPptxBytes(session, "skip");
    const xml = await (await JSZip.loadAsync(out)).file("ppt/slides/slide2.xml")!.async("string");
    const p = xml.split("<a:p>").find((x) => /<a:t>[^<]*クラウドが/.test(x))!; // drawn text, not a card's alt text (#1144)
    expect(p).toContain('sz="2000"');
    expect(html).toMatch(/font-size="26\.7px"[^>]*>クラウドが/); // 20pt at 96px per inch
    for (const [, y, h] of xml.matchAll(/<a:off x="\d+" y="(\d+)"\/><a:ext cx="\d+" cy="(\d+)"\/>/g)) expect(Number(y) + Number(h)).toBeLessThanOrEqual(6858000);
  });
});
