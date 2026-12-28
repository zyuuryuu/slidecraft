/**
 * card-list-hang.test.ts — what real PowerPoint showed on a company template: a card's bullet wrapped back under its
 * mark, the numbers and the conclusion were plain black, and the source note stood on the footer rule.
 */
import { withoutLang } from "./helpers/without-lang";
import { describe, it, expect } from "vitest";
import { renderPaintToSvg } from "../src/engine/svg-writer";
import { planLayoutBlock, paintLayoutBlock } from "../src/engine/layout-block-paint";
import { layoutBlockShapeXml } from "../src/engine/layout-block-ooxml";
import { splitListMark } from "../src/engine/layout-block-list";
import { withSourceRoom } from "../src/engine/source-room";
import { NOTE_FONT_PT } from "../src/engine/field-rescue";
import { drawnSlide } from "../src/engine/group-draw";
import { withTakeawayBand } from "../src/engine/takeaway-band";
import { parseMd } from "../src/engine/md-parser";
import type { LayoutInfo, PlaceholderInfo } from "../src/engine/template-loader";

const BOX = { x: 1, y: 1, w: 2, h: 3 };
const opts = { basePt: 20 };
const text = (src: string) => planLayoutBlock(src, BOX, opts).laid.kids[0];

const ph = (idx: string, type: string, style: object): PlaceholderInfo => ({
  idx, type, name: type, shapeXml: `<p:sp><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm></p:spPr></p:sp>`,
  style: { x: 0.7, y: 1.6, w: 11.93, h: 4.95, fontSize: 20, fontColor: "000000", ...style },
} as unknown as PlaceholderInfo);
const layoutWith = (title = "16324F"): LayoutInfo => ({
  index: 1, name: "タイトルとコンテンツ", decorations: [], images: [], staticTexts: [],
  placeholders: [ph("0", "title", { y: 0.4, h: 0.85, fontSize: 28, fontColor: title }), ph("1", "body", {})],
} as unknown as LayoutInfo);

describe("a list line in a ```layout block", () => {
  it("hangs its mark: the lines are the text alone, wrapped in the room beside the mark", () => {
    const l = text("<p>・先行拠点の担当者が二週間つきそう</p>");
    expect(l.bullet!.mark).toBe("•");
    expect(l.bullet!.indent).toBeCloseTo(20 / 72, 5);
    expect(l.lines!.length).toBeGreaterThan(1);
    expect(l.lines!.join("")).toBe("先行拠点の担当者が二週間つきそう");
    expect(Math.max(...l.lines!.map((s) => s.length)) * 20).toBeLessThanOrEqual((BOX.w - l.bullet!.indent) * 72 + 0.01);
  });

  it("the preview draws every line of the text at one x, right of the mark", () => {
    const svg = renderPaintToSvg((dt) => { paintLayoutBlock(dt, "<p>・先行拠点の担当者が二週間つきそう</p>", BOX, opts); });
    const xs = [...svg.matchAll(/<tspan[^>]*\bx="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(new Set(xs.slice(1)).size).toBe(1);
    expect(xs[1] - xs[0]).toBeCloseTo((20 / 72) * 96, 0);
  });

  it("PowerPoint gets a real bullet or number with a hanging indent, in one paragraph", async () => {
    const { xml } = await layoutBlockShapeXml("<p>・先行拠点の<strong>担当者</strong>が二週間つきそう</p><p>3. 効果を毎月公開する</p>", BOX, opts);
    expect(xml.match(/<a:p>/g)).toHaveLength(2);
    expect(xml).toMatch(/<a:pPr[^>]*marL="254000" indent="-254000"[^>]*>(?:(?!<\/a:pPr>).)*<a:buFont typeface="Arial"\/><a:buChar char="(?:•|&#x2022;)"\/>/);
    expect(xml).toMatch(/<a:buAutoNum type="arabicPeriod" startAt="3"\/>/);
    const words = xml.replace(/<[^>]+>/g, "");
    expect(words).not.toMatch(/・|3\. /);
    expect(words).toContain("先行拠点の担当者が二週間つきそう");
  });

  it("centred text, a heading, a decimal and a lone mark are not list lines", () => {
    const node = (text: string, tag: "p" | "h3" = "p") => ({ t: "text" as const, tag, text, style: {} });
    expect(splitListMark(node("・中央"), "center").mark).toBeUndefined();
    expect(splitListMark(node("1. 準備", "h3"), undefined).mark).toBeUndefined();
    expect(splitListMark(node("1.5倍"), undefined).mark).toBeUndefined();
    expect(splitListMark(node("・"), undefined).mark).toBeUndefined();
  });

  it("bold words after the mark keep their place", () => {
    const l = text("<p>・<strong>端末</strong>を手配</p>");
    expect(l.parts!.flat().map((p) => [p.text, !!p.bold])).toEqual([["端末", true], ["を手配", false]]);
  });
});

describe("a short Japanese text in a narrow card", () => {
  const src = "<p>・端末を手配する</p>";
  const box = { ...BOX, w: 2 }; // six characters beside the mark

  it("ends its lines between words, in as many lines, and the preview and the PPTX agree", async () => {
    const l = planLayoutBlock(src, box, opts).laid.kids[0];
    expect(l.lines).toEqual(["端末を", "手配する"]);
    const { xml } = await layoutBlockShapeXml(src, box, opts);
    expect(xml.match(/<a:p>/g)).toHaveLength(1);
    expect(withoutLang(xml).match(/<a:br\/>/g)).toHaveLength(1);
    expect(xml.match(/<a:pPr/g)).toHaveLength(1);
    const svg = renderPaintToSvg((dt) => { paintLayoutBlock(dt, src, box, opts); });
    expect([...svg.matchAll(/<tspan[^>]*>([^<]*)/g)].map((m) => m[1])).toEqual(["•", "端末を", "手配する"]);
  });

  it("a text that already breaks well, and a long one, are left to PowerPoint", async () => {
    for (const s of ["<p>棚の配置を少し見直す</p>", "<p>先行拠点の人が応援</p>", `<p>${"手順書を一つにまとめる。".repeat(5)}</p>`]) {
      expect((await layoutBlockShapeXml(s, box, opts)).xml).not.toContain("<a:br/>");
    }
  });
});

describe("numbers and conclusion in the template's colours", () => {
  const kpi = (extra = "") => parseMd(`# 表紙\n\n---\n\n# 結論\n\n<!-- kpi -->\n### 作業時間\n- **6.2分**\n\n<!-- kpi -->\n### 誤出荷率\n- **0.03%**\n\n${extra}`).slides[1];

  it("a KPI number takes accent1 where it reads on its card, and stays plain where it does not", () => {
    const code = (accent1: string) => drawnSlide(kpi(), layoutWith(), { accent1, bg1: "FFFFFF", tx1: "000000" }).code!.content;
    expect(code("1F5A87")).toMatch(/<h2 [^>]*color:var\(--accent1\)/);
    expect(code("FFD34D")).not.toMatch(/<h2 [^>]*color:var/);
  });

  it("the conclusion takes the title's colour, but not one made for a dark band", () => {
    const band = (title: string) => {
      const l = layoutWith(title);
      const slide = drawnSlide(kpi("Takeaway: 早く回収できる"), l);
      return withTakeawayBand(slide, l).takeawayBand!.color;
    };
    expect(band("16324F")).toBe("16324F");
    expect(band("FFFFFF")).toBe("000000");
  });
});

describe("the source note", () => {
  const slide = (extra: string) => parseMd(`# 表紙\n\n---\n\n# 表\n\n- 本文\n\n${extra}`).slides[1];

  it("is as large as an image caption and has room above the footer rule", () => {
    expect(NOTE_FONT_PT).toBe(11);
    const raw = layoutWith();
    const out = withSourceRoom(slide("Source: 実績"), raw).placeholders.find((p) => p.idx === "1")!;
    expect(out.style.y + out.style.h).toBeCloseTo(6.55 - 0.18, 5);
    expect(out.shapeXml).toContain(`cy="${Math.round((4.95 - 0.18) * 914400)}"`);
  });

  it("stands right under a card the template draws behind the text, unless something is there", () => {
    const card = (y: number, h: number) => ({ x: 0.5, y, w: 12, h }) as NonNullable<LayoutInfo["decorations"]>[number];
    const raw = { ...layoutWith(), decorations: [card(1, 5.7)] };
    const out = withSourceRoom(slide("Source: 実績"), raw);
    expect(out.placeholders).toBe(raw.placeholders);
    expect(6.55 + out.sourceGap!).toBeCloseTo(6.7 + 0.06, 5);
    expect(out.sourceLeft).toBe(0.5); // the card's left edge, not the text's
    const ruled = { ...raw, decorations: [...raw.decorations, card(6.8, 0.01)] };
    expect(withSourceRoom(slide("Source: 実績"), ruled)).toBe(ruled);
  });

  it("a slide without the row, or a layout with its own box, keeps the same layout", () => {
    const raw = layoutWith();
    expect(withSourceRoom(slide(""), raw)).toBe(raw);
    const own = { ...raw, placeholders: [...raw.placeholders, ph("20", "body", { y: 6.6, h: 0.2 })].map((p) => (p.idx === "20" ? { ...p, name: "Source.Bottom" } : p)) };
    expect(withSourceRoom(slide("Source: 実績"), own)).toBe(own);
  });
});
