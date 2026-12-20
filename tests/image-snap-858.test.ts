/**
 * image-snap-858.test.ts — #858 stage 3: a ROUGH point on a screenshot snaps to the exact box of the UI
 * part under it (image-snap), mapped to the drawn image's % (image-mark-snap), and served to the AI as a
 * ready `<!-- mark: … -->` line by the MCP tool snap_mark (PNG pixels decoded without a browser).
 * Pixels here are synthetic, so every expectation is exact.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { deflateSync } from "node:zlib";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { snapAt, type Pixels, type PxBox } from "../src/engine/image-snap";
import { visibleWindow, pctToPixel, pixelBoxToPct, snapMarkOnImage, circleAround } from "../src/engine/image-mark-snap";
import { decodePng } from "../src/mcp/png-decode";
import { createSession } from "../src/mcp/session";
import { buildServer } from "../src/mcp/server";
import { parseMarkLine } from "../src/engine/figure-marks";
import type { ImageBlock } from "../src/engine/slide-schema";

type Rgb = [number, number, number];
function canvas(w: number, h: number, bg: Rgb): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([...bg, 255], i * 4);
  return { w, h, data };
}
function rect(p: Pixels, b: PxBox, c: Rgb | ((x: number, y: number) => Rgb)): void {
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) p.data.set([...(typeof c === "function" ? c(x, y) : c), 255], (y * p.w + x) * 4);
}
function outline(p: Pixels, b: PxBox, c: Rgb, t = 1): void {
  rect(p, { x: b.x, y: b.y, w: b.w, h: t }, c);
  rect(p, { x: b.x, y: b.y + b.h - t, w: b.w, h: t }, c);
  rect(p, { x: b.x, y: b.y, w: t, h: b.h }, c);
  rect(p, { x: b.x + b.w - t, y: b.y, w: t, h: b.h }, c);
}
/** A blocky "word": `n` glyphs of 8×12 px (two strokes each) with 2 px letter gaps. */
function word(p: Pixels, x: number, y: number, n: number, c: Rgb): PxBox {
  for (let k = 0; k < n; k++) {
    const gx = x + k * 10;
    rect(p, { x: gx, y, w: 2, h: 12 }, c);
    rect(p, { x: gx, y: y + 5, w: 8, h: 2 }, c);
    rect(p, { x: gx + 6, y, w: 2, h: 12 }, c);
  }
  return { x, y, w: n * 10 - 2, h: 12 };
}
const PAD = 3;
const padded = (b: PxBox): PxBox => ({ x: b.x - PAD, y: b.y - PAD, w: b.w + 2 * PAD, h: b.h + 2 * PAD });
const WHITE: Rgb = [255, 255, 255], PAGE: Rgb = [248, 250, 252], BLUE: Rgb = [37, 99, 235], INK: Rgb = [15, 23, 42];

describe("snapAt — the UI part under a rough point", () => {
  const ui = canvas(400, 300, PAGE);
  const button = { x: 40, y: 40, w: 110, h: 36 };
  rect(ui, button, BLUE);
  const label = word(ui, 60, 52, 6, WHITE);
  const link = word(ui, 40, 120, 5, BLUE);
  const card = { x: 200, y: 30, w: 160, h: 100 };
  rect(ui, card, WHITE);
  outline(ui, card, [226, 232, 240]);
  const input = { x: 40, y: 200, w: 180, h: 34 }; // white input with a 1 px border on the off-white page
  rect(ui, input, WHITE);
  outline(ui, input, [148, 163, 184]);

  it("a point on a solid part = that part (padded so the outline clears it)", () => {
    expect(snapAt(ui, 45, 70)).toEqual({ box: padded(button), how: "element" });
  });
  it("a point on the text OF a button = the button (pointing at the label means the button)", () => {
    const r = snapAt(ui, label.x + 1, label.y + 6);
    expect(r).toEqual({ box: padded(button), how: "element-behind-text" });
  });
  it('prefer:"text" = the label itself, not the button', () => {
    const r = snapAt(ui, label.x + 1, label.y + 6, "text");
    expect(r).toEqual({ box: padded(label), how: "content" });
  });
  it("a point in the gap of a link on the page = the whole link (letters joined, not the page)", () => {
    expect(snapAt(ui, link.x + 9, link.y + 2)).toEqual({ box: padded(link), how: "content" });
  });
  it("a part framed by a border (white card / input on an off-white page) includes its border", () => {
    expect(snapAt(ui, 280, 100)).toEqual({ box: padded(card), how: "element" });
    expect(snapAt(ui, 100, 217)).toEqual({ box: padded(input), how: "element" });
  });
  it("empty page = no snap, with the reason", () => {
    const r = snapAt(ui, 300, 260);
    expect(r).toEqual({ error: expect.stringContaining("部品も文字もありません") });
    expect(snapAt(ui, -1, 5)).toEqual({ error: "点が画像の外です" });
  });

  it("a gradient button is ONE part (neighbor-to-neighbor color steps are followed)", () => {
    const p = canvas(200, 100, [11, 17, 32]);
    const b = { x: 30, y: 20, w: 120, h: 40 };
    rect(p, b, (_x, y) => [34, 197 - (y - 20) * 2, 94]);
    expect(snapAt(p, 90, 25)).toEqual({ box: padded(b), how: "element" });
  });
  it("a small icon inside a full-width bar = the icon, not the bar", () => {
    const p = canvas(600, 200, PAGE);
    rect(p, { x: 0, y: 0, w: 600, h: 60 }, WHITE);
    const icon = { x: 500, y: 18, w: 24, h: 24 };
    outline(p, icon, [71, 85, 105], 2);
    const r = snapAt(p, 512, 30); // the icon's hollow middle
    expect(r).toEqual({ box: padded(icon), how: "content" });
  });
});

describe("snapAt — cases found on real screenshots (SlideCraft's own UI, 1× and 2×)", () => {
  it("a stroked icon ON a button (a gear) = the button, even pointing at the icon's hollow middle", () => {
    const p = canvas(300, 120, [38, 44, 55]);
    const btn = { x: 100, y: 20, w: 60, h: 60 };
    rect(p, btn, [53, 61, 73]);
    outline(p, { x: 120, y: 40, w: 20, h: 20 }, [242, 244, 250], 3);
    expect(snapAt(p, 130, 50)).toEqual({ box: padded(btn), how: "element-behind-text" });
    expect(snapAt(p, 121, 45)).toEqual({ box: padded(btn), how: "element-behind-text" });
  });
  it("a line of text in a tall panel = the line, not the panel", () => {
    const p = canvas(500, 300, PAGE);
    const panel = { x: 50, y: 40, w: 400, h: 220 };
    rect(p, panel, [17, 24, 39]);
    const line = word(p, 80, 200, 8, WHITE);
    expect(snapAt(p, line.x + 13, line.y + 2)).toEqual({ box: padded(line), how: "content" });
  });
  it("large text: a word gap wider than body text's still joins (scaled to the line height)", () => {
    const p = canvas(600, 120, PAGE);
    // two 28 px tall words with a 12 px space (a 2× screenshot): letters 16 px wide, 3 px apart
    const glyph = (x: number) => { rect(p, { x, y: 40, w: 3, h: 28 }, INK); rect(p, { x, y: 52, w: 16, h: 3 }, INK); rect(p, { x: x + 13, y: 40, w: 3, h: 28 }, INK); };
    [100, 119, 138].forEach(glyph);
    [166, 185].forEach(glyph);
    expect(snapAt(p, 120, 45)).toEqual({ box: padded({ x: 100, y: 40, w: 101, h: 28 }), how: "content" });
  });
  it("a picture next to text is not joined with it (only text-line heights get wide joins)", () => {
    const p = canvas(500, 300, WHITE);
    rect(p, { x: 40, y: 40, w: 180, h: 110 }, (x, y) => ((x + y) % 12 < 6 ? [124, 58, 237] : [219, 39, 119]));
    word(p, 240, 130, 5, BLUE);
    expect(snapAt(p, 130, 95)).toEqual({ box: padded({ x: 40, y: 40, w: 180, h: 110 }), how: "content" });
  });
});

describe("image-mark-snap — pixels ↔ % of the drawn image (same fit math as export/preview)", () => {
  const img = (fit?: "cover"): ImageBlock => ({ src: "data:image/png;base64,", alt: "", placeholderIdx: "1", aspect: 2, ...(fit ? { fit } : {}) });
  it("contain: the whole image is visible; cover in a square box crops the sides", () => {
    expect(visibleWindow(img(), { x: 0, y: 0, w: 4, h: 4 })).toEqual({ l: 0, t: 0, w: 1, h: 1 });
    const win = visibleWindow(img("cover"), { x: 0, y: 0, w: 4, h: 4 });
    expect(win.l).toBeCloseTo(0.25, 4);
    expect(win.w).toBeCloseTo(0.5, 4);
    expect(pctToPixel(0, 50, win, { w: 400, h: 200 })).toEqual({ x: 100, y: 100 });
    expect(pixelBoxToPct({ x: 100, y: 50, w: 100, h: 100 }, win, { w: 400, h: 200 })).toEqual({ x: 0, y: 25, w: 50, h: 50 });
  });
  it("a circle mark encloses the part (×√2 around its center), clipped to the image", () => {
    const c = circleAround({ x: 40, y: 40, w: 20, h: 10 });
    expect(c.x).toBeCloseTo(35.86, 2);
    expect(c.w).toBeCloseTo(28.28, 2);
    expect(c.h).toBeCloseTo(14.14, 2);
    expect(circleAround({ x: 0, y: 90, w: 20, h: 10 })).toMatchObject({ x: 0, y: 87.93, h: 12.07 }); // clipped at 0% and 100%
  });
  it("snapMarkOnImage returns the part's box in % of the drawn image", () => {
    const p = canvas(400, 200, PAGE);
    rect(p, { x: 103, y: 47, w: 94, h: 46 }, BLUE); // padded → 100,44,100,52
    const r = snapMarkOnImage(p, img(), { x: 0, y: 0, w: 4, h: 2 }, 35, 30);
    expect(r).toEqual({ box: { x: 25, y: 22, w: 25, h: 26 }, how: "element" });
    expect(snapMarkOnImage(p, img(), { x: 0, y: 0, w: 4, h: 2 }, 120, 30)).toEqual({ error: expect.stringContaining("0〜100%") });
  });
});

/** Minimal PNG encoder (8-bit RGBA, filter 0) for the end-to-end test. */
function encodePng(p: Pixels): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(p.w, 0); ihdr.writeUInt32BE(p.h, 4); ihdr.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc((p.w * 4 + 1) * p.h);
  for (let y = 0; y < p.h; y++) Buffer.from(p.data.buffer, y * p.w * 4, p.w * 4).copy(raw, y * (p.w * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

describe("MCP snap_mark — rough point → ready mark line (PNG: no browser needed)", () => {
  const shot = canvas(400, 200, PAGE);
  rect(shot, { x: 103, y: 47, w: 94, h: 46 }, BLUE);
  const png = encodePng(shot);

  it("decodePng reads back the exact pixels", () => {
    const d = decodePng(new Uint8Array(png))!;
    expect(d.w).toBe(400);
    expect(Array.from(d.data.slice((50 * 400 + 110) * 4, (50 * 400 + 110) * 4 + 4))).toEqual([...BLUE, 255]);
  });

  it("returns a mark line that parses back to the snapped box; guards are modeled errors", { timeout: 60_000 }, async () => {
    const server = buildServer(createSession(null));
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    await server.connect(serverT);
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(clientT);
    const template = readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx"));
    const md = `# 保存ボタンの場所\n\n![画面](data:image/png;base64,${png.toString("base64")})`;
    await client.callTool({ name: "new_project", arguments: { templateBase64: template.toString("base64"), markdown: md } });
    const call = async (args: Record<string, unknown>) => {
      const res = (await client.callTool({ name: "snap_mark", arguments: { index: 0, ...args } })) as { content: { text: string }[] };
      return JSON.parse(res.content[0].text);
    };
    const ok = await call({ x: 35, y: 30, label: "ここを押す" });
    expect(ok.box).toEqual({ x: 25, y: 22, w: 25, h: 26 });
    expect(ok.snappedTo).toBe("part");
    expect(parseMarkLine(ok.line)).toEqual({ mark: { shape: "rect", x: 25, y: 22, w: 25, h: 26, label: "ここを押す" } });
    const circle = await call({ x: 35, y: 30, shape: "circle" });
    expect(circle.box.w).toBeCloseTo(25 * Math.SQRT2, 1); // encloses the button's corners
    expect((await call({ x: 90, y: 90 })).code).toBe("mark-snap-failed"); // empty page
    expect((await call({ x: 35, y: 30, image: 2 })).code).toBe("mark-no-image");
  });
});

describe("get_image_grid page — the drawn image's visible window under a labeled 10% grid", () => {
  it("cover: the image is enlarged and shifted so exactly the visible window fills the canvas", async () => {
    const { imageGridHtml } = await import("../src/mcp/mark-tools");
    const image: ImageBlock = { src: "data:image/png;base64,AAAA", alt: "", placeholderIdx: "1", aspect: 2, fit: "cover" };
    const g = imageGridHtml(image, { x: 0, y: 0, w: 4, h: 4 }, 800);
    expect([g.width, g.height]).toEqual([800, 800]);
    expect(g.html).toContain("left:-400px;top:0px;width:1600px;height:800px"); // window l=.25 w=.5
    expect(g.html.match(/>(\d0)</g)?.length).toBe(18); // 10..90 on both axes
    expect(g.html).not.toMatch(/<script/i);
  });
});
