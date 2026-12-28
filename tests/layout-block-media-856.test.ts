/**
 * layout-block-media-856.test.ts — #856 (ADR-0044 D4): pictures and simple vector drawings in a ```layout
 * block. One painter for preview SVG and PPTX; the picture is embedded as this slide's media; the src
 * passes the Markdown image's gate; the crop is the Markdown image's rule (fitImageInBox).
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { parseLayoutBlock } from "../src/engine/layout-block-parse";
import { paintLayoutBlock, planLayoutBlock } from "../src/engine/layout-block-paint";
import { layoutBlockShapeXml } from "../src/engine/layout-block-ooxml";
import { renderPaintToSvg } from "../src/engine/svg-writer";
import { parseMd } from "../src/engine/md-parser";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { generatePptx } from "../src/engine/placeholder-filler";

/** A 4×2 px red PNG (aspect 2). */
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEElEQVR4nGO4rK8PRwzIHACBIgmJR7o2iQAAAABJRU5ErkJggg==";
const BOX = { x: 1, y: 2, w: 9.6, h: 4.8 };
const svgOf = (src: string) => renderPaintToSvg((t) => { paintLayoutBlock(t, src, BOX, { basePt: 18 }); });

describe("<img>", () => {
  it("accepts a raster base64 data URI and reads its aspect; refuses anything else (reported)", () => {
    const ok = parseLayoutBlock(`<img src="${PNG}" alt="赤"/>`);
    expect(ok.issues).toEqual([]);
    const img = ok.root.children[0];
    expect(img.t === "img" && img.aspect).toBe(2);
    for (const bad of ["https://example.com/a.png", "data:image/svg+xml;base64,PHN2Zz4=", "javascript:alert(1)"]) {
      const r = parseLayoutBlock(`<img src="${bad}"/>`);
      expect(r.root.children).toEqual([]);
      expect(r.issues.map((i) => i.code)).toContain("tag");
    }
    expect(parseLayoutBlock(`<img src="${PNG}" onerror="x"/>`).issues.map((i) => i.message).join()).toMatch(/onerror/);
  });

  it("cover crops (srcRect / slice), circle clips (ellipse) — the same box in preview and PPTX", async () => {
    const src = `<img src="${PNG}" alt="写真" style="width:288px; height:288px; object-fit:cover; border-radius:50%"/>`;
    const svg = svgOf(src);
    const { xml, images } = await layoutBlockShapeXml(src, BOX, { basePt: 18 });
    expect(images).toEqual([PNG]);
    expect(svg).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(svg).toMatch(/<clipPath id="[^"]+"><ellipse /);
    expect(xml).toContain('<a:srcRect l="25000" r="25000"/>'); // aspect 2 into a square → 25 % off each side
    expect(xml).toContain('prst="ellipse"');
    expect(xml).toContain('r:embed="__LBIMG0__"');
    expect(xml).toContain('descr="写真"');
    expect(xml).not.toContain("SlideCraftImage-"); // the placeholder rect was swapped for the picture
    const s = svg.match(/<image href="[^"]+" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/)!.slice(1).map((v) => Number(v) / 96);
    const p = xml.match(/<p:pic>[\s\S]*?<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/)!.slice(1).map((v) => Number(v) / 914400);
    p.forEach((v, i) => expect(v).toBeCloseTo(s[i], 2));
  });

  it("contain (default) letterboxes inside the box, uncropped", async () => {
    const src = `<img src="${PNG}" style="height:288px"/>`;
    const { xml } = await layoutBlockShapeXml(src, BOX, { basePt: 18 });
    expect(xml).not.toContain("<a:srcRect");
    const [, , cx, cy] = xml.match(/<p:pic>[\s\S]*?<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/)!.slice(1).map(Number);
    expect(cx / cy).toBeCloseTo(2, 3);
  });

  describe("export embeds it as this slide's media", () => {
    let tpl: TemplateData;
    beforeAll(async () => { tpl = await loadTemplate(readFileSync(resolve(__dirname, "../public/templates/slide/技術報告_スタンダード水色_TemplateOnly.pptx"))); });
    it("rIdLayoutN rel → ppt/media file with the PNG bytes; the pic references it", async () => {
      const md = `# 表紙\n\n---\n\n# 写真つき\n\n\`\`\`layout\n<div style="display:flex; gap:24px"><img src="${PNG}" style="width:384px; object-fit:cover; border-radius:16px"/><p style="flex:1">説明</p></div>\n\`\`\`\n`;
      const zip = await JSZip.loadAsync(await generatePptx(parseMd(md), tpl));
      const slide = await zip.file("ppt/slides/slide2.xml")!.async("string");
      const rels = await zip.file("ppt/slides/_rels/slide2.xml.rels")!.async("string");
      expect(slide).toMatch(/r:embed="rIdLayout1"/);
      expect(slide).toContain('prst="roundRect"');
      const target = rels.match(/Id="rIdLayout1"[^>]*Target="\.\.\/media\/([^"]+)"/)?.[1] ?? rels.match(/Target="\.\.\/media\/([^"]+)"[^>]*Id="rIdLayout1"/)?.[1];
      expect(target).toBeDefined();
      const bytes = await zip.file(`ppt/media/${target}`)!.async("base64");
      expect(`data:image/png;base64,${bytes}`).toBe(PNG);
      expect(await zip.file("[Content_Types].xml")!.async("string")).toContain('Extension="png"');
    });
  });
});

describe("<svg>", () => {
  const DRAW = `<svg viewBox="0 0 100 50" style="width:480px"><rect x="0" y="0" width="100" height="50" rx="8" fill="var(--bg2)"/><circle cx="25" cy="25" r="15" fill="var(--accent1)"/><path d="M50 25 L90 25" stroke="var(--accent2)" stroke-width="4" fill="none"/><line x1="0" y1="49" x2="100" y2="49" stroke="var(--tx2)"/></svg>`;
  it("each shape is one outline in both outputs, grouped, theme colours only", async () => {
    const svg = svgOf(DRAW);
    const { xml } = await layoutBlockShapeXml(DRAW, BOX, { basePt: 18 });
    expect((svg.match(/<path /g) ?? []).length).toBe(4); // attribute names with digits (x1, y2) parse
    // Each leaves as PowerPoint's own shape where it has one, and as a free-form outline otherwise.
    expect([...xml.matchAll(/<a:prstGeom prst="(\w+)"|<a:(custGeom)>/g)].map((m) => m[1] ?? m[2])).toEqual(["roundRect", "ellipse", "custGeom", "line"]);
    expect(xml).toContain("<p:grpSp>");
    expect(planLayoutBlock(DRAW, BOX, { basePt: 18 }).issues).toEqual([]);
  });
  it("viewBox scales uniformly (meet): 100×50 into 480px wide → 5in × 2.5in", () => {
    const { laid } = planLayoutBlock(DRAW, BOX, { basePt: 18 });
    const k = laid.kids[0];
    expect(k.w).toBeCloseTo(5, 6);
    expect(k.h).toBeCloseTo(2.5, 6);
  });
  it("reports literal colours, unknown children, text and a missing viewBox", () => {
    const codes = (src: string) => parseLayoutBlock(src).issues.map((i) => i.code);
    expect(codes(`<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#f00"/></svg>`)).toContain("color");
    expect(parseLayoutBlock(`<svg viewBox="0 0 10 10"><g><rect width="1" height="1"/></g><text>x</text>y</svg>`).issues.length).toBeGreaterThanOrEqual(2);
    expect(codes(`<svg><rect width="1" height="1"/></svg>`)).toContain("tag");
    expect(codes(`<svg viewBox="0 0 10 10"><path d="M0 0 L1 1 url(x)"/></svg>`)).toContain("tag");
  });
});
