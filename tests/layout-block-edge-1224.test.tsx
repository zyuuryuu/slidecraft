/**
 * layout-block-edge-1224.test.tsx — #1224: a ```layout block starts where the text does, not at the edge of its box, on
 * a template whose boxes keep PowerPoint's own space around the text. Preview, export, diagnostics and the drawn groups
 * read one box (R8); the bundled templates, whose boxes keep none, stay as they were.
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
import { layoutBlockBox } from "../src/engine/layout-block-paint";
import { parseMd } from "../src/engine/md-parser";
import { buildCatalog } from "../src/engine/template-catalog";
import { autoSelectLayout, loadTemplate } from "../src/engine/template-loader";
import { fieldSlotOf } from "../src/engine/field-rows";
import { planFieldRescue } from "../src/engine/field-rescue";
import { bindContentByRole } from "../src/engine/placeholder-binding";
import { bodyPlaceholders } from "../src/engine/visual-placement";
import * as S from "../src/mcp/session";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const bytesOf = (f: string) => new Uint8Array(readFileSync(resolve(DIR, f)));
const EMU = 914400;
const fence = (body: string) => `\`\`\`layout\n${body}\n\`\`\``;
const MD = `# 三つの成果\n\n${fence(`<div style="flex:1; background:var(--accent1)"><p>売上は伸びた</p></div>`)}`;

/** A bundled template whose boxes state no space around the text, so that PowerPoint's own (0.1in a side) counts. */
async function withDefaultInsets(): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytesOf(FILES.find((f) => f.includes("技術報告"))!));
  for (const path of Object.keys(zip.files).filter((p) => /^ppt\/slide(Layouts|Masters)\/[^/]+\.xml$/.test(p))) {
    zip.file(path, (await zip.file(path)!.async("string")).replace(/ [lr]Ins="\d+"/g, ""));
  }
  return zip.generateAsync({ type: "uint8array" });
}

/** Left and right edge (inches) of the block's filled box, and the slide's XML. */
async function exported(bytes: Uint8Array, md: string) {
  const s = S.createSession(null);
  await S.newProject(s, Buffer.from(bytes), md);
  const xml = await (await JSZip.loadAsync((await S.exportPptxBytes(s, "reject", "native")).bytes)).file("ppt/slides/slide1.xml")!.async("string");
  const box = xml.split("<p:sp>").find((sp) => /<a:solidFill><a:schemeClr val="accent1"/.test(sp))!;
  const [, x] = box.match(/<a:off x="(\d+)"/)!, [, w] = box.match(/<a:ext cx="(\d+)"/)!;
  return { left: Number(x) / EMU, right: (Number(x) + Number(w)) / EMU, xml };
}

describe("#1224 layoutBlockBox", () => {
  it.each(FILES)("%s: a body box without space around its text is taken whole", async (f) => {
    const bodies = (await loadTemplate(bytesOf(f))).layouts.flatMap((l) => bodyPlaceholders(l.placeholders)).filter((p) => p.style.insets?.l === 0 && p.style.insets.r === 0);
    expect(bodies.length).toBeGreaterThan(0);
    for (const { style } of bodies) expect(layoutBlockBox({ style })).toEqual({ x: style.x, y: style.y, w: style.w, h: style.h });
  });

  it("gives up the space at the left and right, never the height", () => {
    const style = { x: 1, y: 2, w: 8, h: 4, insets: { l: 0.1, t: 0.05, r: 0.2, b: 0.05 } };
    const box = layoutBlockBox({ style });
    expect([box.x, box.y, box.w, box.h].map((v) => Number(v.toFixed(4)))).toEqual([1.1, 2, 7.7, 4]);
  });
});

describe("#1224 a template with PowerPoint's own space around the text", () => {
  it("block and title start at the same place, in the export and in the preview", async () => {
    const bytes = await withDefaultInsets();
    const t = await loadTemplate(bytes);
    const slide = parseMd(MD).slides[0];
    const layout = findSlideLayout(t, slide, autoSelectLayout(slide, 0, 1, buildCatalog(t)))!;
    const title = layout.placeholders.find((p) => p.inferredFunction === "title" || p.type === "title")!.style;
    const body = bodyPlaceholders(layout.placeholders)[0].style;
    expect([title.insets?.l, body.insets?.l]).toEqual([0.1, 0.1]);

    const { left, right } = await exported(bytes, MD);
    expect(left).toBeCloseTo(title.x + 0.1, 3);
    expect(right).toBeCloseTo(body.x + body.w - 0.1, 3);

    const html = renderToStaticMarkup(<SlideCard slide={slide} slideIndex={0} layout={layout} masterBgColor={t.masterBgColor} scale={96} isActive={false} onClick={() => {}} exportMode themeColors={t.themeColors} themeFonts={t.themeFonts} />);
    const xs = [...html.matchAll(/<rect[^>]*\bx="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(xs.some((x) => Math.abs(x - left) < 0.001 || Math.abs(x / 96 - left) < 0.001 || Math.abs(x / 72 - left) < 0.001)).toBe(true);
  });

  it("the source line starts where the text of the box does, under a table or a chart too", async () => {
    const t = await loadTemplate(await withDefaultInsets());
    const layout = { ...t.layouts.find((l) => l.name === "Content.1Body.Single")! };
    layout.placeholders = layout.placeholders.filter((p) => fieldSlotOf(p) !== "source");
    const body = bodyPlaceholders(layout.placeholders)[0];
    const at = (content: string) => {
      const slide = parseMd(`# 題名\n\n${content}\n\nSource: 管理会計`).slides[0];
      return planFieldRescue(slide, layout, bindContentByRole(slide, layout.placeholders)).note!.rect.x - body.style.x;
    };
    expect(at(fence("<div><p>あ</p></div>"))).toBeCloseTo(0.1, 6);
    expect(at("売上は伸びた")).toBeCloseTo(0.1, 6);
    expect(at("| 地域 | 人口 |\n|---|---|\n| 東京 | 1400 |")).toBeCloseTo(0.1, 6);
    expect(at("```diagram\ntype: bar\ncategories: [A, B]\nseries:\n  - {name: 数, values: [1, 2]}\n```")).toBeCloseTo(0.1, 6);
  });

  it("cards drawn from the items stand in the same box, and the review measures it", async () => {
    const bytes = await withDefaultInsets();
    const t = await loadTemplate(bytes);
    const body = bodyPlaceholders(t.layouts.find((l) => l.name === "Content.1Body.Single")!.placeholders)[0];
    const box = layoutBlockBox(body);
    // Exactly as wide as the box: fits it, and 0.1in more does not.
    const wide = (w: number) => parseMd(`# 幅\n\n${fence(`<div style="display:flex"><div style="width:${Math.floor(w * 96)}px"><p>あ</p></div></div>`)}`);
    const issues = (w: number) => diagnoseDeck(wide(w), buildCatalog(t), t.layouts).filter((i) => i.id === "layout-block-fit");
    expect(issues(box.w)).toEqual([]);
    expect(issues(box.w + 0.1)).not.toEqual([]);
  });
});
