/**
 * layout-block-854.test.ts — #854 (ADR-0044 D1): the ```layout block (safe HTML/CSS subset → native shapes).
 * Parser closes the vocabulary, the solver is deterministic and never overlaps, the painter gives the
 * SVG preview and the PPTX the same boxes, and the diagnostics report what was ignored.
 */
import { describe, it, expect } from "vitest";
import { parseLayoutBlock, parseColor } from "../src/engine/layout-block-parse";
import { contrastRatio } from "../src/engine/contrast";
import { planLayoutBlock, paintLayoutBlock } from "../src/engine/layout-block-paint";
import { parsePathD, svgNodeToSegs } from "../src/engine/svg-path-geom";
import { renderPaintToSvg } from "../src/engine/svg-writer";
import { paintToShapeXml } from "../src/engine/pptx-writer";
import { layoutBlockShapeXml } from "../src/engine/layout-block-ooxml";

export const CARDS3 = `<div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:24px">
  <div style="background:color-mix(in srgb, var(--accent1) 12%, white); border-radius:12px; padding:20px; display:flex; flex-direction:column; gap:10px">
    <icon name="rocket" style="color:var(--accent1); width:48px"/>
    <h3>速く作る</h3>
    <p>原稿を書けば、会社テンプレに沿ったスライドが数分で出ます。</p>
  </div>
  <div style="background:color-mix(in srgb, var(--accent1) 12%, white); border-radius:12px; padding:20px; display:flex; flex-direction:column; gap:10px">
    <icon name="shield-check" style="color:var(--accent1); width:48px"/>
    <h3>崩れない</h3>
    <p>色と書体はテーマの値だけ。ブランドから外れません。</p>
  </div>
  <div style="background:color-mix(in srgb, var(--accent1) 12%, white); border-radius:12px; padding:20px; display:flex; flex-direction:column; gap:10px">
    <icon name="sparkles" style="color:var(--accent1); width:48px"/>
    <h3>AI が直せる</h3>
    <p>はみ出しや読みにくさは診断で返るので、AI が自分で直せます。</p>
  </div>
</div>`;
const BOX = { x: 0.8, y: 1.8, w: 11.7, h: 4.8 };


describe("parse: the subset is closed", () => {
  it("reads tags, styles and theme colours", () => {
    const { root, issues } = parseLayoutBlock(CARDS3);
    expect(issues).toEqual([]);
    const grid = root.children[0];
    expect(grid.t).toBe("box");
    if (grid.t !== "box") return;
    expect(grid.style.cols).toEqual([1, 1, 1]);
    expect(grid.children).toHaveLength(3);
    expect(parseColor("color-mix(in srgb, var(--accent1) 12%, white)")).toEqual({ token: "accent1", mix: { pct: 12, with: "white" } });
  });
  it("reports — never passes through — literal colours, unknown CSS, unknown tags and attributes", () => {
    const { root, issues } = parseLayoutBlock(`<div style="background:#ff0000; position:absolute" onclick="x"><script>alert(1)</script><p>ok</p></div>`);
    const codes = issues.map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(["color", "css", "tag"]));
    expect(issues.length).toBe(4);
    const div = root.children[0];
    expect(div.t === "box" && div.children.map((c) => c.t)).toEqual(["text"]); // the script is gone, the <p> kept
  });
});

describe("solver: deterministic, inside the box, no overlap", () => {
  it("3 equal cards fill the width with the gap and share one height", () => {
    const { laid, issues } = planLayoutBlock(CARDS3, BOX, { basePt: 18 });
    expect(issues).toEqual([]);
    const cards = laid.kids[0].kids;
    expect(cards).toHaveLength(3);
    const gap = 24 / 96;
    const w = (BOX.w - 2 * gap) / 3;
    cards.forEach((c, i) => {
      expect(c.x).toBeCloseTo(BOX.x + i * (w + gap), 6);
      expect(c.w).toBeCloseTo(w, 6);
      expect(c.h).toBeCloseTo(cards[0].h, 6);
      expect(c.y + c.h).toBeLessThanOrEqual(BOX.y + BOX.h + 1e-9);
    });
    // siblings never overlap
    for (let i = 1; i < cards.length; i++) expect(cards[i].x).toBeGreaterThanOrEqual(cards[i - 1].x + cards[i - 1].w);
    // same input → same boxes
    expect(JSON.stringify(planLayoutBlock(CARDS3, BOX, { basePt: 18 }).laid)).toBe(JSON.stringify(laid));
  });
  it("reports overflow instead of shrinking silently", () => {
    const long = `<div style="display:flex; flex-direction:column; gap:40px">${"<p>とても長い本文がここに入ります。とても長い本文がここに入ります。</p>".repeat(12)}</div>`;
    const { issues } = planLayoutBlock(long, BOX, { basePt: 18 });
    expect(issues.map((i) => i.code)).toContain("overflow");
  });
  it("flex row: flex:1 children share the free width after a fixed one", () => {
    const { laid } = planLayoutBlock(`<div style="display:flex; gap:0px"><div style="width:192px"></div><div style="flex:1"></div><div style="flex:3"></div></div>`, BOX, { basePt: 18 });
    const [a, b, c] = laid.kids[0].kids;
    expect(a.w).toBeCloseTo(2, 6);
    expect(b.w).toBeCloseTo((BOX.w - 2) / 4, 6);
    expect(c.w).toBeCloseTo(((BOX.w - 2) * 3) / 4, 6);
  });
});

describe("diagnostics", () => {
  it("contrast and min-font are reported from the same pass", () => {
    const { issues } = planLayoutBlock(`<div style="background:var(--bg2)"><p style="color:var(--bg1)">薄い</p><p style="font-size:small">小</p></div>`, BOX, { basePt: 9 });
    expect(issues.map((i) => i.code)).toEqual(expect.arrayContaining(["contrast", "min-font"]));
    expect(contrastRatio("000000", "FFFFFF")).toBeCloseTo(21, 1);
  });
  it("an unknown icon is reported", () => {
    expect(planLayoutBlock(`<icon name="no-such-icon"/>`, BOX, { basePt: 18 }).issues.map((i) => i.code)).toContain("icon");
  });
});

describe("svg geometry → M/L/C/Z", () => {
  it("relative commands, H/V and arcs become absolute cubics", () => {
    const s = parsePathD("M2 2h4v4a2 2 0 0 1-2 2z");
    expect(s[0]).toEqual({ op: "M", x: 2, y: 2 });
    expect(s[1]).toEqual({ op: "L", x: 6, y: 2 });
    expect(s[2]).toEqual({ op: "L", x: 6, y: 6 });
    const last = s[s.length - 2];
    expect(last.op).toBe("C");
    if (last.op === "C") { expect(last.x).toBeCloseTo(4, 9); expect(last.y).toBeCloseTo(8, 9); }
    expect(s[s.length - 1]).toEqual({ op: "Z" });
  });
  it("compact arc flags (lucide style '0 01.5.5') parse", () => {
    const s = parsePathD("M0 0a1 1 0 01.5.5");
    const c = s[s.length - 1];
    expect(c.op === "C" && [c.x, c.y]).toEqual([0.5, 0.5]);
  });
  it("circle → 4 cubics closed", () => {
    expect(svgNodeToSegs(["circle", { cx: 12, cy: 12, r: 10 }]).map((g) => g.op).join("")).toBe("MCCCCZ");
  });
});

describe("one painter, two targets (preview SVG ⇔ PPTX)", () => {
  it("draws the same shapes, texts and icon outlines in both", async () => {
    const svg = renderPaintToSvg((t) => { paintLayoutBlock(t, CARDS3, BOX, { basePt: 18 }); });
    const { xml } = await layoutBlockShapeXml(CARDS3, BOX, { basePt: 18 });
    // 3 cards → 3 rounded rects; 3 icons → 3 paths/custGeoms; 6 text boxes
    expect((svg.match(/<rect /g) ?? []).length).toBe(3);
    expect((xml.match(/prst="roundRect"/g) ?? []).length).toBe(3);
    expect((svg.match(/<path /g) ?? []).length).toBe(3);
    expect((xml.match(/<a:custGeom>/g) ?? []).length).toBe(3);
    expect((xml.match(/cap="rnd"/g) ?? []).length).toBe(3);
    for (const t of ["速く作る", "崩れない", "AI が直せる"]) { expect(svg).toContain(t); expect(xml).toContain(t); }
    // each card is one group in the PPTX (moves as one object)
    expect((xml.match(/<p:grpSp>/g) ?? []).length).toBeGreaterThanOrEqual(3);
    // geometry agreement: every rounded rect's offset in the PPTX == the SVG rect's x/y (inches → EMU / px)
    const svgRects = [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => m.slice(1, 5).map((v) => Number(v) / 96));
    const pptRects = [...xml.matchAll(/<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/><\/a:xfrm><a:prstGeom prst="roundRect"/g)].map((m) => m.slice(1, 5).map((v) => Number(v) / 914400));
    expect(pptRects).toHaveLength(3);
    pptRects.forEach((r, i) => r.forEach((v, j) => expect(v).toBeCloseTo(svgRects[i][j], 2)));
  });
  it("text lines are pre-wrapped identically (same line strings in both)", async () => {
    const svg = renderPaintToSvg((t) => { paintLayoutBlock(t, CARDS3, BOX, { basePt: 18 }); });
    const xml = await paintToShapeXml((t) => { paintLayoutBlock(t, CARDS3, BOX, { basePt: 18 }); });
    const svgLines = [...svg.matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map((m) => m[1]);
    const pptLines = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]);
    expect(pptLines).toEqual(svgLines);
  });
});

// ── Wiring: md round trip, layout choice, export and preview on a shipped template ──
import { readFileSync } from "fs";
import { resolve } from "path";
import { createHash } from "crypto";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { SlideCard } from "../src/components/SlidePreview";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { loadTemplate, autoSelectLayout, findLayout, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { generatePptx } from "../src/engine/placeholder-filler";
import { beforeAll } from "vitest";

const MD = `# 表紙\n\n---\n\n# 3 つの理由\n\n\`\`\`layout\n${CARDS3}\n\`\`\`\n`;
const TPL = resolve(__dirname, "../public/templates/slide/技術報告_スタンダード水色_TemplateOnly.pptx");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

describe("wired as a ```layout fence (no SlideIR change)", () => {
  let tpl: TemplateData;
  beforeAll(async () => { tpl = await loadTemplate(readFileSync(TPL)); });

  it("round-trips through the Markdown serializer byte-for-byte in the block", () => {
    const s = parseMd(MD).slides[1];
    expect(s.code?.lang).toBe("layout");
    const again = parseMd(serializeMd(parseMd(MD))).slides[1];
    expect(again.code).toEqual(s.code);
  });

  it("picks a plain content layout (not the monospace code layout)", () => {
    const deck = parseMd(MD);
    const catalog = buildCatalog(tpl);
    const name = autoSelectLayout(deck.slides[1], 1, 2, catalog);
    // #841: the default template's layouts are named by role (Content.1Body.Single), not 本文 — judge by role.
    expect(catalog.find((e) => e.name === name)?.role).toBe("content");
    expect(name).toBe("Content.1Body.Single");
  });

  it("exports native shapes (roundRect / custGeom / text) and the preview draws the same texts; golden", async () => {
    const deck = parseMd(MD);
    const zip = await JSZip.loadAsync(await generatePptx(deck, tpl));
    const xml = await zip.file("ppt/slides/slide2.xml")!.async("string");
    expect((xml.match(/prst="roundRect"/g) ?? []).length).toBe(3);
    expect((xml.match(/<a:custGeom>/g) ?? []).length).toBe(3);
    expect(xml).not.toContain("&lt;div"); // the source is not dumped as monospace text
    const layout = findLayout(tpl, autoSelectLayout(deck.slides[1], 1, 2, buildCatalog(tpl)))!;
    const html = renderToStaticMarkup(createElement(SlideCard, {
      slide: deck.slides[1], slideIndex: 1, totalSlides: 2, layout, masterBgColor: tpl.masterBgColor,
      masterDecorations: tpl.masterDecorations, masterStaticTexts: tpl.masterStaticTexts,
      themeColors: tpl.themeColors, themeFonts: tpl.themeFonts, scale: 96, exportMode: true,
    }));
    for (const t of ["速く作る", "崩れない", "AI が直せる"]) { expect(xml).toContain(t); expect(html).toContain(t); }
    // theme font references resolved to the template's faces in the export (#605's rule)
    expect(xml).not.toMatch(/typeface="\+m[jn]-lt"/);
    expect({ slideXml: sha(xml), previewSvg: sha(html) }).toMatchSnapshot();
  });
});

// ── #854: diagnostics in get_deck_issues, AI guide, untrusted input ──
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { slideSystemPrompt } from "../src/engine/llm-prompts";

describe("#854 diagnostics ride diagnoseDeck (get_deck_issues / GUI)", () => {
  let tpl: TemplateData;
  beforeAll(async () => { tpl = await loadTemplate(readFileSync(TPL)); });
  const deckOf = (block: string) => parseMd(`# 表紙\n\n---\n\n# 試験\n\n\`\`\`layout\n${block}\n\`\`\`\n`);

  it("overflow / contrast → layout-block-fit; ignored CSS / literal colour → layout-block-unsupported", () => {
    const deck = deckOf(`<div style="display:flex; flex-direction:column; gap:60px; position:absolute">${"<p>長い本文が続きます。長い本文が続きます。</p>".repeat(10)}<p style="color:var(--bg1)">見えない</p><div style="background:#ff0000"></div></div>`);
    const ids = diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts, tpl.themeColors).filter((d) => d.slideIndex === 1).map((d) => `${d.id}:${d.level}`);
    expect(ids).toEqual(expect.arrayContaining(["layout-block-fit:warn", "layout-block-unsupported:warn"]));
    const msgs = diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts, tpl.themeColors).filter((d) => d.id?.startsWith("layout-block")).map((d) => d.message);
    expect(msgs.some((m) => /コントラスト/.test(m))).toBe(true);
    expect(msgs.some((m) => /はみ出し|収まりません/.test(m))).toBe(true);
    expect(msgs.some((m) => /position/.test(m))).toBe(true);
  });
  it("a clean block adds nothing; without template colours the contrast check is skipped", () => {
    const deck = deckOf(CARDS3);
    expect(diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts, tpl.themeColors).filter((d) => d.id?.startsWith("layout-block"))).toEqual([]);
    const low = deckOf(`<p style="color:var(--bg1)">見えない</p>`);
    expect(diagnoseDeck(low, buildCatalog(tpl), tpl.layouts).filter((d) => d.id === "layout-block-fit")).toEqual([]);
  });
  it("the AI guide advertises the block, the theme tokens and every icon the renderer has", () => {
    const p = slideSystemPrompt(buildCatalog(tpl));
    expect(p).toContain("```layout");
    expect(p).toContain("var(--accent1)");
    for (const n of ["rocket", "shield-check", "sparkles"]) expect(p).toContain(n);
  });
});

describe("#854 untrusted input never reaches the outputs as markup", () => {
  const EVIL = `<div style="background:url(javascript:alert(1)); color:expression(alert(1))" onclick="alert(1)"><script>alert(1)</script><img src="x" onerror="alert(1)"/><p onmouseover="alert(1)">&lt;script&gt;x&lt;/script&gt; " onload="y</p><icon name="rocket&quot; onload=&quot;z"/></div>`;
  it("SVG preview and PPTX carry the text escaped and none of the active content", async () => {
    const svg = renderPaintToSvg((t) => { paintLayoutBlock(t, EVIL, BOX, { basePt: 18 }); });
    const xml = await paintToShapeXml((t) => { paintLayoutBlock(t, EVIL, BOX, { basePt: 18 }); });
    for (const out of [svg, xml]) {
      expect(out).not.toMatch(/javascript:|expression\(|<script|<img|\son[a-z]+\s*=\s*"/i); // no active content, no live attribute
    }
    expect(svg).toContain("&lt;script&gt;x&lt;/script&gt;"); // shown as text, escaped
    const { issues } = planLayoutBlock(EVIL, BOX, { basePt: 18 });
    expect(issues.map((i) => i.code)).toEqual(expect.arrayContaining(["css", "tag", "icon"]));
  });
});
