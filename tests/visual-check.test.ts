/**
 * scripts/visual-check（見た目確認を安い順に行う試作ツール）の純粋部分のテスト。
 * ブラウザを使う部分（画素の比較・切り出し）は e2e と同じく実ブラウザが要るので、ここでは
 * 構造の読み取り・規則・差分・領域のまとめ方・トークン見積もり・行差分を固定する。
 */
import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { readZip } from "../scripts/visual-check/lib/zip.mjs";
import { extractDeck } from "../scripts/visual-check/lib/pptx-structure.mjs";
import { checkDeck, diffDecks, formatDeck, estimateTextHeight } from "../scripts/visual-check/lib/pptx-checks.mjs";
import { contrast } from "../scripts/visual-check/lib/pptx-color.mjs";
import { maskToRegions, cropLayout } from "../scripts/visual-check/lib/regions.mjs";
import { imageTokens, textTokens } from "../scripts/visual-check/lib/tokens.mjs";
import { lineDiff } from "../scripts/visual-check/lib/ui-structure.mjs";
import { summarize } from "../scripts/visual-check/lib/ledger.mjs";

const EMU = 914400;
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const xfrm = (x: number, y: number, w: number, h: number, tag = "a:xfrm") =>
  `<${tag}><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></${tag}>`;
const rel = (id: string, type: string, target: string) =>
  `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
const rels = (...r: string[]) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${r.join("")}</Relationships>`;
const sp = (id: number, name: string, body: string, opts: { ph?: string; box?: string; sz?: number } = {}) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr>${opts.ph ?? ""}</p:nvPr></p:nvSpPr><p:spPr>${opts.box ?? ""}</p:spPr>` +
  `<p:txBody><a:bodyPr/><a:p>${body ? `<a:r><a:rPr lang="ja-JP"${opts.sz ? ` sz="${opts.sz * 100}"` : ""}/><a:t>${body}</a:t></a:r>` : ""}</a:p></p:txBody></p:sp>`;

/** A 1-slide deck: title inherits its box from the layout; a scaled group holds a 6pt label. */
async function makeDeck(slideBody: string, bg?: string, layoutTitleLst?: string): Promise<Uint8Array> {
  const z = new JSZip();
  z.file("ppt/presentation.xml", `<p:presentation ${NS}><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst><p:sldSz cx="${13.33 * EMU}" cy="${7.5 * EMU}"/></p:presentation>`);
  z.file("ppt/_rels/presentation.xml.rels", rels(rel("rId1", "slide", "slides/slide1.xml")));
  const bgFill = bg?.startsWith("<") ? bg : `<a:solidFill><a:srgbClr val="${bg}"/></a:solidFill>`; // "RRGGBB" or a fill element
  const bgXml = bg ? `<p:bg><p:bgPr>${bgFill}</p:bgPr></p:bg>` : "";
  z.file("ppt/slides/slide1.xml", `<p:sld ${NS}><p:cSld>${bgXml}<p:spTree>${slideBody}</p:spTree></p:cSld></p:sld>`);
  z.file("ppt/slides/_rels/slide1.xml.rels", rels(rel("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml")));
  let title = sp(2, "Title", "", { ph: '<p:ph type="title"/>', box: xfrm(0.5, 0.3, 12, 1) });
  if (layoutTitleLst) title = title.replace("<a:bodyPr/>", `<a:bodyPr/><a:lstStyle>${layoutTitleLst}</a:lstStyle>`);
  z.file("ppt/slideLayouts/slideLayout1.xml", `<p:sldLayout ${NS}><p:cSld name="Title Only"><p:spTree>${title}</p:spTree></p:cSld></p:sldLayout>`);
  z.file("ppt/slideLayouts/_rels/slideLayout1.xml.rels", rels());
  return z.generateAsync({ type: "uint8array" });
}
const group = (inner: string) =>
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="10" name="fig"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${1 * EMU}" y="${2 * EMU}"/><a:ext cx="${4 * EMU}" cy="${2 * EMU}"/><a:chOff x="0" y="0"/><a:chExt cx="${2 * EMU}" cy="${1 * EMU}"/></a:xfrm></p:grpSpPr>${inner}</p:grpSp>`;

describe("PPTX structure (tier 1)", () => {
  it("readZip round-trips entries", async () => {
    const z = new JSZip();
    z.file("a.txt", "こんにちは");
    z.file("b/c.xml", "<x/>", { compression: "STORE" });
    const m = readZip(await z.generateAsync({ type: "uint8array", compression: "DEFLATE" }));
    expect(new TextDecoder().decode(m.get("a.txt"))).toBe("こんにちは");
    expect(new TextDecoder().decode(m.get("b/c.xml"))).toBe("<x/>");
  });

  it("resolves placeholder boxes from the layout and maps group child coordinates", async () => {
    const deck = extractDeck(await makeDeck(
      sp(2, "Title 1", "四半期報告", { ph: '<p:ph type="title"/>' }) +
      group(sp(11, "label", "42%", { box: xfrm(0.5, 0.25, 0.5, 0.25), sz: 6 })),
    ));
    expect(deck.slideW).toBe(13.33);
    const [s] = deck.slides;
    expect(s.layout).toBe("Title Only");
    const title = s.shapes.find((x: { id: string }) => x.id === "2");
    expect(title).toMatchObject({ box: { x: 0.5, y: 0.3, w: 12, h: 1 }, inherited: true, text: "四半期報告", ph: "title" });
    // group scales ×2: child (0.5,0.25 0.5×0.25) → (1+1, 2+0.5) 1×0.5
    const label = s.shapes.find((x: { id: string }) => x.id === "11");
    expect(label).toMatchObject({ box: { x: 2, y: 2.5, w: 1, h: 0.5 }, group: 1, sizes: [6] });
    const fig = s.shapes.find((x: { id: string }) => x.id === "10");
    expect(fig).toMatchObject({ kind: "figure", box: { x: 1, y: 2, w: 4, h: 2 } });
    expect(formatDeck(deck)).toContain('shape #2[title] "Title 1" @0.5,0.3 12x1(ph) "四半期報告"');
  });

  it("rules flag off-slide, overlap, small fonts (one line per slide) and estimated overflow", async () => {
    const long = "長い本文".repeat(40);
    const deck = extractDeck(await makeDeck(
      sp(2, "Title 1", "題", { ph: '<p:ph type="title"/>' }) +
      sp(3, "Body", long, { box: xfrm(0.5, 1.2, 6, 1), sz: 18 }) +
      sp(4, "Note", "注記", { box: xfrm(12, 7, 2, 1), sz: 9 }) +
      sp(5, "Over", "重なり", { box: xfrm(1, 2.2, 2, 1), sz: 12 }) +
      group(sp(11, "a", "x", { box: xfrm(0, 0, 0.5, 0.25), sz: 6 }) + sp(12, "b", "y", { box: xfrm(1, 0, 0.5, 0.25), sz: 6 })),
    ));
    const rules = checkDeck(deck).map((f: { rule: string; msg: string }) => `${f.rule}: ${f.msg}`);
    expect(rules.some((r: string) => r.startsWith("OFF_SLIDE") && r.includes("#4"))).toBe(true);
    expect(rules.some((r: string) => r.startsWith("TEXT_OVERFLOW_EST") && r.includes("#3"))).toBe(true);
    expect(rules.some((r: string) => r.startsWith("OVERLAP") && r.includes("#5") && r.includes("#10"))).toBe(true);
    const small = rules.filter((r: string) => r.startsWith("SMALL_FONT"));
    expect(small).toHaveLength(1);
    expect(small[0]).toContain("3 text shape(s) at 6/9pt");
  });

  it("diffDecks reports only what changed", async () => {
    const a = extractDeck(await makeDeck(sp(3, "Body", "本文", { box: xfrm(1, 1, 4, 1), sz: 18 })));
    const b = extractDeck(await makeDeck(sp(3, "Body", "本文（改）", { box: xfrm(1, 2, 4, 1), sz: 16 })));
    expect(diffDecks(a, a)).toEqual([]);
    expect(diffDecks(a, b)).toEqual([
      's1 #3 "Body" @1,1 4x1 → @1,2 4x1',
      's1 #3 "Body" text "本文" → "本文（改）"',
      's1 #3 "Body" font 18 → 16pt',
    ]);
  });

  it("estimateTextHeight grows with wrapped lines", () => {
    expect(estimateTextHeight("あ".repeat(10), 18, 6)).toBeLessThan(estimateTextHeight("あ".repeat(100), 18, 6));
  });
});

describe("PPTX rules added by the template × sample sweep (#830)", () => {
  const colored = (id: number, name: string, text: string, color: string, box: string, extra = "") =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${box}${extra}</p:spPr>` +
    `<p:txBody><a:bodyPr/><a:p><a:r><a:rPr sz="1400"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:rPr><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;

  it("WCAG contrast: black/white 21:1, same colour 1:1", () => {
    expect(contrast("000000", "FFFFFF")).toBeCloseTo(21, 0);
    expect(contrast("1E293B", "1E293B")).toBeCloseTo(1, 5);
  });

  it("LOW_CONTRAST: dark text on a dark slide background is flagged; on its own light fill it is not", async () => {
    const deck = extractDeck(await makeDeck(
      colored(3, "edge label", "取込", "1E293B", xfrm(1, 1, 1, 0.3)) +
      colored(4, "node", "処理", "1E293B", xfrm(3, 1, 2, 1), '<a:solidFill><a:srgbClr val="F1F5F9"/></a:solidFill>'),
      "111C3D",
    ));
    const f = checkDeck(deck).filter((x: { rule: string }) => x.rule === "LOW_CONTRAST");
    expect(f).toHaveLength(1);
    expect(f[0].msg).toContain('1 text shape(s) below 3:1, worst #3 "edge label" 1E293B on 111C3D');
  });

  it("LOW_CONTRAST stays silent when the background colour is unknown", async () => {
    const deck = extractDeck(await makeDeck(colored(3, "t", "x", "1E293B", xfrm(1, 1, 1, 0.3))));
    deck.slides[0].background = null; // e.g. a picture background
    expect(checkDeck(deck).some((x: { rule: string }) => x.rule === "LOW_CONTRAST")).toBe(false);
  });

  const gradFill = (...stops: string[]) =>
    `<a:gradFill><a:gsLst>${stops.map((s, i) => `<a:gs pos="${i * 50000}">${s}</a:gs>`).join("")}</a:gsLst><a:lin ang="5400000"/></a:gradFill>`;
  const rgb = (v: string, mods = "") => `<a:srgbClr val="${v}">${mods}</a:srgbClr>`;
  const low = async (body: string, bgFill?: string) =>
    checkDeck(extractDeck(await makeDeck(body, bgFill))).filter((x: { rule: string }) => x.rule === "LOW_CONTRAST").map((x: { msg: string }) => x.msg);
  const DARK = gradFill(rgb("2F2F36"), rgb("232328"));

  it("#924 LOW_CONTRAST: dark text on a dark gradient page is flagged against the stop it reads worst on", async () => {
    const [msg, ...more] = await low(colored(3, "axis", "売上", "1E293B", xfrm(1, 1, 1, 0.3)), DARK);
    expect(more).toEqual([]);
    expect(msg).toContain('worst #3 "axis" 1E293B on 232328 (gradient) = 1.07:1');
    // readable at one end only: still a finding
    expect(await low(colored(3, "t", "x", "1E293B", xfrm(1, 1, 1, 0.3)), gradFill(rgb("FFFFFF"), rgb("232328")))).toHaveLength(1);
    expect(await low(colored(3, "t", "x", "FFFFFF", xfrm(1, 1, 1, 0.3)), DARK)).toEqual([]);
  });

  it("#924 LOW_CONTRAST: a gradient panel is what its text is judged on, not the page below", async () => {
    const panel = (fill: string) => `<p:sp><p:nvSpPr><p:cNvPr id="3" name="panel"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(1, 1, 6, 4)}${fill}</p:spPr></p:sp>`;
    const on = (fill: string, color: string) => low(panel(fill) + colored(4, "t", "x", color, xfrm(2, 2, 1, 0.3)), "FFFFFF");
    expect(await on(DARK, "1E293B")).toHaveLength(1);
    expect(await on(DARK, "FFFFFF")).toEqual([]); // white on the white page would be 1:1
    // a see-through stop, a picture: the colour is unknown, so no finding
    expect(await on(gradFill(rgb("000000"), rgb("000000", '<a:alpha val="0"/>')), "FFFFFF")).toEqual([]);
    expect(await on('<a:blipFill><a:blip r:embed="rId9"/></a:blipFill>', "FFFFFF")).toEqual([]);
  });

  it("#924 LOW_CONTRAST stays silent on a picture background", async () => {
    expect(await low(colored(3, "t", "x", "1E293B", xfrm(1, 1, 1, 0.3)), '<a:blipFill><a:blip r:embed="rId9"/></a:blipFill>')).toEqual([]);
  });

  it("TEXT_OVERFLOW_EST uses the shape's own text insets", async () => {
    const box = (ins: string) =>
      `<p:sp><p:nvSpPr><p:cNvPr id="3" name="label"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(1, 1, 0.4, 0.22)}</p:spPr>` +
      `<p:txBody><a:bodyPr wrap="square"${ins}/><a:p><a:r><a:rPr sz="900"/><a:t>HTTPS</a:t></a:r></a:p></p:txBody></p:sp>`;
    const rules = async (ins: string) => checkDeck(extractDeck(await makeDeck(box(ins)))).map((x: { rule: string }) => x.rule);
    expect(await rules("")).toContain("TEXT_OVERFLOW_EST"); // default insets leave 0.2in for 5 chars → wraps
    expect(await rules(' lIns="0" rIns="0" tIns="0" bIns="0"')).not.toContain("TEXT_OVERFLOW_EST");
  });

  it("a placeholder without its own size takes the layout's size (baseSize) for TEXT_OVERFLOW_EST", async () => {
    // 3 lines at the layout's 40pt cannot fit 0.5in; the slide XML carries no sz at all
    const body = sp(3, "Title", "一行目</a:t></a:r></a:p><a:p><a:r><a:t>二行目</a:t></a:r></a:p><a:p><a:r><a:t>三行目", { ph: '<p:ph type="title"/>', box: xfrm(0.5, 0.3, 12, 0.5) });
    const deck = extractDeck(await makeDeck(body, undefined, '<a:lvl1pPr><a:defRPr sz="4000"/></a:lvl1pPr>'));
    expect(deck.slides[0].shapes[0]).toMatchObject({ sizes: [], baseSize: 40 });
    expect(checkDeck(deck).map((x: { rule: string }) => x.rule)).toContain("TEXT_OVERFLOW_EST");
    // defPPr (all levels) counts too — the bundled templates' footers declare their size this way
    const small = extractDeck(await makeDeck(body, undefined, '<a:defPPr><a:defRPr sz="1100"/></a:defPPr>'));
    expect(small.slides[0].shapes[0].baseSize).toBe(11);
    // without a known size the rule stays silent (no guess)
    expect(checkDeck(extractDeck(await makeDeck(body))).map((x: { rule: string }) => x.rule)).not.toContain("TEXT_OVERFLOW_EST");
  });

  it("OVERLAP ignores an icon drawn inside its heading box", async () => {
    const icon = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="10" name="icon"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xfrm(1, 1, 0.3, 0.3)}</p:grpSpPr></p:grpSp>`;
    const deck = extractDeck(await makeDeck(sp(3, "Heading", "散在", { box: xfrm(1, 1, 3, 0.5), sz: 18 }) + icon));
    expect(checkDeck(deck).some((x: { rule: string }) => x.rule === "OVERLAP")).toBe(false);
  });
});

describe("pixel regions (tier 2/4)", () => {
  it("clusters nearby changed cells into one padded box and keeps distant ones apart", () => {
    const cols = 20, rows = 10, m = new Uint8Array(cols * rows);
    m[1 * cols + 1] = 1; m[1 * cols + 2] = 1; m[2 * cols + 3] = 1; // one island
    m[8 * cols + 17] = 1; // another, far away
    const r = maskToRegions(m, cols, rows, 16, { pad: 0 });
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ x: 16, y: 16, w: 48, h: 32 });
    expect(r[1]).toMatchObject({ x: 272, y: 128, w: 16, h: 16 });
  });

  it("falls back to one enclosing box when there are too many islands", () => {
    const cols = 40, rows = 4, m = new Uint8Array(cols * rows);
    for (let x = 0; x < cols; x += 4) m[x] = 1;
    expect(maskToRegions(m, cols, rows, 10, { pad: 0, maxRegions: 3 })).toHaveLength(1);
  });

  it("stacks wide regions and scales to the edge budget", () => {
    expect(cropLayout(672, 64, 768)).toMatchObject({ stacked: true, scale: 1 });
    expect(cropLayout(100, 400, 768)).toMatchObject({ stacked: false, scale: 1 });
    expect(cropLayout(2000, 100, 768).scale).toBeCloseTo(768 / 2000);
  });
});

describe("token ledger", () => {
  it("image tokens follow ceil(w/28)·ceil(h/28) with the 2576px / 4784-token caps", () => {
    expect(imageTokens(1280, 720)).toBe(46 * 26);
    expect(imageTokens(1920, 1080)).toBe(69 * 39);
    expect(imageTokens(4000, 3000)).toBeLessThanOrEqual(4784);
    expect(imageTokens(4000, 3000)).toBeGreaterThan(4500);
  });
  it("text estimate counts CJK per char and other text per 4 chars", () => {
    expect(textTokens("あいう")).toBe(3);
    expect(textTokens("abcdefgh")).toBe(2);
  });
  it("summarize compares the ladder with full screenshots", () => {
    const s = summarize([
      { textTokens: 14, imageTokens: 0, fullShotTokens: 1196, verdict: "PASS" },
      { textTokens: 50, imageTokens: 100, fullShotTokens: 1196, verdict: "LOOK" },
    ]);
    expect(s).toMatchObject({ checks: 2, ladderTokens: 164, fullShotTokens: 2392, byVerdict: { PASS: 1, LOOK: 1 } });
  });
});

describe("accessibility line diff", () => {
  it("prints removed lines before added ones and drops unchanged context", () => {
    const a = "- heading\n- button \"開く\"\n- button \"AI\"";
    const b = "- heading\n- button \"ファイル\"\n- button \"AI\"";
    expect(lineDiff(a, b)).toEqual(['- - button "開く"', '+ - button "ファイル"']);
    expect(lineDiff(a, a)).toEqual([]);
  });
});
