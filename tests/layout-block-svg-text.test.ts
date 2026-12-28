/**
 * layout-block-svg-text.test.ts — ADR-0044 D5: `<text>`, see-through fills, dashes and arrowheads in a ```layout
 * drawing. Standard SVG in; native, editable PowerPoint shapes and text out; the preview draws what PowerPoint will.
 */
import { describe, it, expect } from "vitest";
import { parseLayoutBlock } from "../src/engine/layout-block-parse";
import { issueRule, paintLayoutBlock, planLayoutBlock } from "../src/engine/layout-block-paint";
import { layoutBlockShapeXml } from "../src/engine/layout-block-ooxml";
import { layoutBlockPrompt } from "../src/engine/layout-block-guide";
import { layoutTextFields, setLayoutText } from "../src/engine/layout-block-text";
import { partColor, setPartAttr, setPartColor, svgParts } from "../src/engine/layout-block-svg-edit";
import type { SvgDrawing, SvgPiece } from "../src/engine/layout-block-svg";
import { DASH_PATTERN, dashPreset, headPt, withHeads } from "../src/engine/path-line";
import { renderPaintToSvg } from "../src/engine/svg-writer";

/** 10in × 4in; a viewBox of 1000×400 is drawn at 1 unit = 0.01in = 0.72pt. */
const BOX = { x: 1, y: 2, w: 10, h: 4 };
const OPTS = { basePt: 18, fonts: { heading: "Arial", body: "Arial", ea: "Yu Gothic" } as never };
const draw = (inner: string, vb = "0 0 1000 400") => `<svg viewBox="${vb}">${inner}</svg>`;
const plan = (src: string) => planLayoutBlock(src, BOX, OPTS);
const drawing = (src: string): SvgDrawing => plan(src).laid.kids[0].drawing!;
const texts = (src: string) => drawing(src).pieces.filter((p): p is SvgPiece & { k: "text" } => p.k === "text");
const codes = (inner: string) => plan(draw(inner)).issues.map((i) => i.code);
const svgOf = (src: string) => renderPaintToSvg((t) => { paintLayoutBlock(t, src, BOX, OPTS); });
const xmlOf = async (src: string) => (await layoutBlockShapeXml(src, BOX, OPTS)).xml;
const T = (attrs: string, body = "計画") => `<text ${attrs}>${body}</text>`;

describe("<text>", () => {
  it("font-size is in viewBox units, or a step of the template's body size", () => {
    expect(texts(draw(T('x="10" y="50" font-size="25"')))[0].lines[0].pt).toBeCloseTo(18, 6);
    expect(texts(draw(T('x="10" y="50" font-size="large"')))[0].lines[0].pt).toBeCloseTo(22.5, 6);
    expect(texts(draw(T('x="10" y="50"')))[0].lines[0].pt).toBe(18);
  });
  it("text-anchor puts the box on its anchor, and the paragraph is aligned the same way", async () => {
    const at = (a: string) => texts(draw(T(`x="500" y="200" text-anchor="${a}"`)))[0].box;
    expect(at("start").x).toBeCloseTo(6, 6);
    expect(at("middle").x + at("middle").w / 2).toBeCloseTo(6, 6);
    expect(at("end").x + at("end").w).toBeCloseTo(6, 6);
    expect(await xmlOf(draw(T('x="500" y="200" text-anchor="middle"')))).toContain('algn="ctr"');
    expect(await xmlOf(draw(T('x="500" y="200" text-anchor="end"')))).toContain('algn="r"');
  });
  it("y is the baseline; every line's baseline is where it is written, in one text box of real paragraphs", async () => {
    const src = draw(T('x="100" y="100" font-size="25"', '見出し<tspan x="100" dy="40" font-size="20">説明</tspan><tspan x="100" dy="1.1em" font-size="20">続き</tspan>'));
    const base = [...svgOf(src).matchAll(/<tspan x="[\d.]+" y="([\d.]+)"/g)].map((m) => Number(m[1]) / 96);
    [3, 3.4, 3.62].forEach((want, i) => expect(base[i]).toBeCloseTo(want, 1));
    const xml = await xmlOf(src);
    expect(xml.match(/<p:sp>/g)).toHaveLength(1);
    expect(xml.match(/<a:p>/g)).toHaveLength(3);
    expect(xml).toContain("<a:spcBef><a:spcPts");
    expect(xml).toContain('wrap="none"');
  });
  it("lines on different anchors are separate text boxes", () => {
    expect(texts(draw(T('x="100" y="100"', '左<tspan x="600">右</tspan>')))).toHaveLength(2);
  });
  it("a tspan with no position styles a stretch of the line", async () => {
    const xml = await xmlOf(draw(T('x="100" y="100"', '<tspan font-weight="bold" fill="var(--accent1)">40%</tspan> が進む')));
    expect(xml.match(/<a:p>/g)).toHaveLength(1);
    const runs = [...xml.matchAll(/<a:r>([\s\S]*?)<\/a:r>/g)].map((m) => m[1]);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toContain('b="1"');
    expect(runs[0]).toContain('schemeClr val="accent1"');
    expect(runs[1]).not.toContain('schemeClr val="accent1"');
  });
  it("with no fill it is dark or light, whichever reads on what is under it", () => {
    const [on, off] = texts(draw(`<circle cx="100" cy="100" r="60" fill="var(--accent1)"/>${T('x="100" y="100" text-anchor="middle"')}${T('x="500" y="100"')}`));
    expect(on.lines[0].color).toEqual({ token: "bg1" });
    expect(off.lines[0].color).toBeUndefined();
  });
  it("reports what it does not read; characters outside <text> and an inline font-size are not lost silently", () => {
    expect(parseLayoutBlock(draw("はだか")).issues[0].message).toContain("<text");
    expect(parseLayoutBlock(draw(T('x="1" y="1" transform="rotate(3)"'))).issues.map((i) => i.message).join()).toContain("transform");
    expect(parseLayoutBlock(draw(T('x="1" y="1" fill="#f00"'))).issues.map((i) => i.code)).toEqual(["color"]);
    expect(parseLayoutBlock(draw(T('x="1" y="1"', 'a<tspan font-size="9">b</tspan>'))).issues).toHaveLength(1);
  });
});

describe("fills and lines", () => {
  it("fill-opacity / stroke-opacity / opacity reach both outputs", async () => {
    const src = draw('<circle cx="100" cy="100" r="50" fill="var(--accent1)" fill-opacity="0.35"/><rect x="200" y="50" width="100" height="100" stroke="var(--accent2)" opacity="50%"/>');
    const svg = svgOf(src), xml = await xmlOf(src);
    expect(svg).toContain('fill-opacity="0.35"');
    expect(svg).toContain('stroke-opacity="0.5"');
    expect(xml).toContain('<a:schemeClr val="accent1"><a:alpha val="35000"/></a:schemeClr>');
    expect(xml.match(/<a:alpha val="50000"\/>/g)).toHaveLength(2);
    expect(parseLayoutBlock(draw('<circle cx="1" cy="1" r="1" fill-opacity="3"/>')).issues).toHaveLength(1);
  });
  it("a dash is PowerPoint's nearest preset, and the preview draws that preset", async () => {
    expect([[1, 1], [1, 3], [3, 1], [3, 2], [4, 3], [10, 3], [4, 3, 1, 3], [8, 3, 1, 3]].map(dashPreset)).toEqual(["sysDot", "dot", "sysDash", "dash", "dash", "lgDash", "dashDot", "lgDashDot"]);
    for (const [name, p] of Object.entries(DASH_PATTERN)) expect(dashPreset(p)).toBe(name);
    const src = draw('<line x1="0" y1="50" x2="500" y2="50" stroke="var(--accent1)" stroke-width="2" stroke-dasharray="8 6"/>');
    expect(await xmlOf(src)).toContain('<a:prstDash val="dash"/>');
    const sw = 2 * 0.96;
    expect(svgOf(src)).toContain(`stroke-dasharray="${[4, 3].map((n) => Math.round(n * sw * 100) / 100).join(" ")}"`);
  });
  it("arrowheads: url(#…) and plain names, both ends, any marker definition is accepted", async () => {
    const src = draw('<defs><marker id="a" orient="auto"><path d="M0 0L9 5L0 9z" fill="#333"/></marker></defs><line x1="500" y1="50" x2="100" y2="20" stroke="var(--accent1)" stroke-width="2" marker-start="dot" marker-end="url(#a)"/>');
    expect(parseLayoutBlock(src).issues).toEqual([]);
    const xml = await xmlOf(src), svg = svgOf(src);
    expect(xml).toContain('<a:headEnd type="oval" w="med" len="med"/><a:tailEnd type="triangle" w="med" len="med"/></a:ln>');
    expect(xml).toMatch(/<a:xfrm flipH="1" flipV="1">/);
    expect(svg).toMatch(/<circle [^>]*\/>/);
    expect(svg).toContain(`<polygon points="${(1 + 1) * 96},211.2 `); // the tip is the line's end
    expect(parseLayoutBlock(draw('<defs><linearGradient id="g"/></defs>')).issues).toHaveLength(1);
    expect(parseLayoutBlock(draw('<circle cx="1" cy="1" r="1" marker-end="arrow"/>')).issues).toHaveLength(1);
  });
  it("the line stops under its head, and the head follows a curve", () => {
    const line = { color: "000000", width: 4, end: "triangle" as const };
    const len = headPt(4) / 72;
    const straight = withHeads([{ op: "M", x: 0, y: 0 }, { op: "L", x: 1, y: 0 }], line);
    expect(straight.segs[1]).toMatchObject({ op: "L", y: 0 });
    expect((straight.segs[1] as { x: number }).x).toBeCloseTo(1 - len, 6);
    const curve = withHeads([{ op: "M", x: 0, y: 0 }, { op: "C", x1: 1, y1: 0, x2: 2, y2: 1, x: 2, y: 2 }], line);
    const last = curve.segs[1] as { x: number; y: number };
    expect(Math.hypot(2 - last.x, 2 - last.y)).toBeCloseTo(len, 6);
    expect(withHeads([{ op: "M", x: 0, y: 0 }, { op: "L", x: 1, y: 0 }, { op: "Z" }], line).heads).toEqual([]);
  });
  it("shapes are PowerPoint's own where it has them, with the lines the preview draws (flat caps, mitred corners)", async () => {
    const xml = await xmlOf(draw('<rect x="0" y="0" width="100" height="50" rx="10" stroke="var(--tx1)"/><line x1="0" y1="80" x2="100" y2="80" stroke="var(--tx1)"/>'));
    expect(xml).toContain('<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 20000"/></a:avLst></a:prstGeom>');
    expect(xml).toContain('cap="flat"');
    expect(xml).toContain('<a:miter lim="800000"/>');
    expect(xml).toMatch(/<a:ext cx="914400" cy="0"\/><\/a:xfrm><a:prstGeom prst="line">/);
    expect(xml).not.toContain("SlideCraftPath");
  });
});

describe("what a writer who cannot see the slide is told", () => {
  const box = '<rect x="100" y="100" width="100" height="60" fill="var(--accent1)"/>';
  it("clean drawings say nothing", () => {
    expect(codes(box + T('x="150" y="130" text-anchor="middle" dominant-baseline="middle" font-size="20"'))).toEqual([]);
    // Two overlapping circles: a text on both runs on from one into the other.
    expect(codes(`<circle cx="300" cy="200" r="150" fill="var(--accent1)" fill-opacity="0.3"/><circle cx="500" cy="200" r="150" fill="var(--accent2)" fill-opacity="0.3"/>${T('x="400" y="200" text-anchor="middle" font-size="40"', "両方の店")}`)).toEqual([]);
  });
  it("too small, out of its shape, out of the drawing, over another text, under a shape, unreadable, an unseen line", () => {
    expect(codes(T('x="10" y="50" font-size="10"'))).toEqual(["min-font"]);
    expect(codes(box + T('x="150" y="130" text-anchor="middle" font-size="25"', "とても長い名前"))).toEqual(["overflow"]);
    expect(codes(`<rect x="0" y="0" width="1000" height="400" fill="var(--bg2)"/>${box}${T('x="150" y="130" text-anchor="middle" font-size="25"', "とても長い名前")}`)).toContain("overflow");
    expect(codes(T('x="950" y="50" font-size="25"', "はみ出す文字"))).toEqual(["overflow"]);
    expect(codes('<circle cx="990" cy="50" r="40"/>')).toEqual(["overflow"]);
    expect(codes(T('x="10" y="50" font-size="25"') + T('x="30" y="55" font-size="25"', "実行"))).toEqual(["overlap"]);
    expect(codes(T('x="110" y="140" font-size="25"') + box)).toEqual(["overlap"]);
    expect(codes(box + T('x="110" y="140" font-size="25" fill="var(--accent1)"'))).toEqual(["contrast"]);
    expect(codes('<line x1="0" y1="50" x2="100" y2="50" stroke="var(--bg1)"/>')).toEqual(["contrast"]);
    expect(issueRule({ code: "overlap", message: "" })).toBe("layout-block-fit");
  });
});

it("a drawing with no height of its own is fitted into what the block has; one with a height keeps it", () => {
  const k = plan(`<p>前書き</p>${draw("<circle cx=\"5\" cy=\"5\" r=\"5\"/>", "0 0 100 100")}`);
  expect(k.issues).toEqual([]);
  expect(k.laid.kids[1].y + k.laid.kids[1].h).toBeCloseTo(BOX.y + BOX.h, 6);
  expect(plan('<svg viewBox="0 0 100 100" style="height:480px"><circle cx="5" cy="5" r="5"/></svg>').issues.map((i) => i.code)).toEqual(["overflow"]);
});

it("a drawing that is the whole block stands in the middle of the box", () => {
  const k = plan(draw("", "0 0 1000 200")).laid.kids[0];
  expect([k.y, k.h]).toEqual([3, 2]);
});

it("the guide's drawing is read without complaint", () => {
  const samples = [...layoutBlockPrompt().matchAll(/```layout\n([\s\S]*?)\n```/g)].map((m) => m[1]).filter((s) => s.startsWith("<svg"));
  expect(samples).toHaveLength(1);
  expect(plan(samples[0].replace("…", "")).issues).toEqual([]);
});

describe("editing in place (the slide form)", () => {
  const SRC = draw(`\n  <rect x="0" y="0" width="100" height="50" fill="color-mix(in srgb, var(--accent1) 12%, white)"/>\n  <text x="10" y="20" font-size="20">\n    計画 &amp; 実行<tspan x="10" dy="1.2em">1 周</tspan>\n  </text>\n`);
  it("each line of a <text> is a field; only its characters change", () => {
    const f = layoutTextFields(SRC)!;
    expect(f.map((x) => [x.tag, x.text])).toEqual([["text", "計画 & 実行"], ["text", "1 周"]]);
    expect(setLayoutText(SRC, f, 1, "2 周")!.src).toBe(SRC.replace("1 周", "2 周"));
  });
  it("parts carry their attributes; one value is set, added or removed", () => {
    const [rect, text, span] = svgParts(SRC);
    expect([rect.tag, text.tag, text.text, span.tag]).toEqual(["rect", "text", "計画 & 実行 1 周", "tspan"]);
    expect(partColor(rect, "fill")).toEqual({ token: "accent1", mix: { pct: 12, with: "white" } });
    expect(setPartColor(SRC, rect, "fill", "accent2")).toBe(SRC.replace("--accent1", "--accent2"));
    expect(setPartAttr(SRC, rect, "fill-opacity", "0.5")).toBe(SRC.replace('white)"/>', 'white)" fill-opacity="0.5"/>'));
    expect(setPartAttr(SRC, text, "font-size", null)).toBe(SRC.replace(' font-size="20"', ""));
    expect(setPartAttr(SRC, rect, "width", "abc")).toBeNull();
    expect(setPartAttr(SRC, rect, "width", "100")).toBe(SRC);
  });
});
