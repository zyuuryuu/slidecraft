/**
 * mcp-export-png.test.ts — `export_png` and `--print-png`: the deck as one ZIP of numbered 1920×1080 PNGs.
 *  - the pictures are the shared slide drawing (the same document the PDF prints), whole to the last pixel column;
 *  - failures are never silent: no browser, Mermaid that cannot be drawn, a browser that dies, a reply too large to send.
 * Real-browser cases stay out of the required CI job (#281), as in mcp-export-pdf.test.ts.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import JSZip from "jszip";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { readPrintReply } from "../src/ipc/print-pdf";
import { printHtmlToPngs } from "../src/mcp/pdf-print";
import { assertSendable, exportPngZip, printPngFromStdin, slideFileNames } from "../src/mcp/png-export";
import { renderPrintHtml } from "../src/mcp/pdf-export";
import { buildServer } from "../src/mcp/server";
import { createSession, newProject, type Session } from "../src/mcp/session";
import { findBrowser } from "../src/mcp/slide-raster";

const TEMPLATE = resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx");
const MD = "# 四半期経営レビュー\n> 経営企画部\n\n---\n\n# 現状分析\n\n- 売上高は前年比120%で推移\n\n---\n\n# 体制\n\n```mermaid\nclassDiagram\nA <|-- B\n```";
const SANKEY = "# 流れ\n\n```mermaid\nsankey-beta\nA,B,10\n```";

const IS_CI = process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true";
const BROWSER = findBrowser()?.path;
const REAL_BROWSER = !!BROWSER && (!IS_CI || process.env.SLIDECRAFT_E2E_BROWSER === "1");
const NO_BROWSER = { SLIDECRAFT_BROWSER_CANDIDATES: "/nonexistent/a" } as NodeJS.ProcessEnv;

let template: Uint8Array;
beforeAll(() => {
  template = new Uint8Array(readFileSync(TEMPLATE));
  if (process.getuid?.() === 0) vi.stubEnv("SLIDECRAFT_BROWSER_NO_SANDBOX", "1");
});
const temps: string[] = [];
afterEach(() => temps.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

async function session(md = MD, root: string | null = null): Promise<Session> {
  const s = createSession(root);
  await newProject(s, template, md);
  return s;
}

/** Decode an 8-bit RGB/RGBA, non-interlaced PNG (what Chromium writes). */
function decodePng(png: Uint8Array): { width: number; height: number; at: (x: number, y: number) => number[] } {
  const b = Buffer.from(png);
  expect(b.subarray(1, 4).toString()).toBe("PNG");
  const [width, height, bpp] = [b.readUInt32BE(16), b.readUInt32BE(20), b[25] === 6 ? 4 : 3];
  const idat: Buffer[] = [];
  for (let o = 8; o < b.length; o += b.readUInt32BE(o) + 12) if (b.toString("latin1", o + 4, o + 8) === "IDAT") idat.push(b.subarray(o + 8, o + 8 + b.readUInt32BE(o)));
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const left = i >= bpp ? px[y * stride + i - bpp] : 0;
      const up = y ? px[(y - 1) * stride + i] : 0;
      const corner = y && i >= bpp ? px[(y - 1) * stride + i - bpp] : 0;
      const p = left + up - corner;
      const [dl, du, dc] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
      const paeth = dl <= du && dl <= dc ? left : du <= dc ? up : corner;
      px[y * stride + i] = raw[y * (stride + 1) + 1 + i] + [0, left, up, (left + up) >> 1, paeth][filter];
    }
  }
  return { width, height, at: (x, y) => [...px.subarray(y * stride + x * bpp, y * stride + x * bpp + 3)] };
}

describe("file names", () => {
  it("are numbered from 1 and sort in slide order", () => {
    expect(slideFileNames(3)).toEqual(["slide-01.png", "slide-02.png", "slide-03.png"]);
    const many = slideFileNames(120);
    expect([many[0], many[119]]).toEqual(["slide-001.png", "slide-120.png"]);
    expect([...many].sort()).toEqual(many);
  });
});

describe("never-silent failures", () => {
  it("no Chrome/Edge → browser-not-found, from the tool path and from --print-png", async () => {
    await expect(exportPngZip(await session(), "reject", NO_BROWSER)).rejects.toMatchObject({ code: "browser-not-found" });
    const reply = await printPngFromStdin(Readable.from([Buffer.from("<p>x</p>")]), NO_BROWSER);
    expect(readPrintReply(JSON.stringify(reply))).toEqual({ kind: "noBrowser" });
  });

  it("Mermaid that would vanish is rejected before any browser starts", async () => {
    await expect(exportPngZip(await session(SANKEY), "reject", NO_BROWSER)).rejects.toThrow(/変換不能な Mermaid/);
  });

  it("a browser that exits is a modeled error that speaks of the images, not of a PDF", async () => {
    const e = await printHtmlToPngs("/bin/false", "<p>x</p>").catch((x: Error) => x);
    expect(e).toMatchObject({ code: "raster-failed" });
    expect((e as Error).message).not.toContain("PDF");
  });

  it("a base64 reply past the client's 10MB line limit is refused with the way out", () => {
    expect(() => assertSendable(null, 8_000_000)).toThrow(/--root/);
    expect(() => assertSendable(null, 1_000_000)).not.toThrow();
    expect(() => assertSendable("/scope", 80_000_000)).not.toThrow(); // written to a file, never sent
  });
});

describe.skipIf(!REAL_BROWSER)("real browser", () => {
  it("one 1920×1080 picture per slide, each showing its own slide", async () => {
    const { bytes, slides, skipped } = await exportPngZip(await session());
    expect({ slides, skipped }).toEqual({ slides: 3, skipped: [] });
    const zip = await JSZip.loadAsync(bytes);
    expect(Object.keys(zip.files)).toEqual(["slide-01.png", "slide-02.png", "slide-03.png"]);
    const pngs = await Promise.all(Object.values(zip.files).map((f) => f.async("uint8array")));
    for (const p of pngs) expect(decodePng(p)).toMatchObject({ width: 1920, height: 1080 });
    expect(new Set(pngs.map((p) => Buffer.from(p).toString("base64"))).size).toBe(3);
  }, 60_000);

  it("each picture is exactly its own slide, painted to every edge", async () => {
    // Slides of the real stage size in flat colours: any offset, scroll error or uncovered edge shows as another colour.
    const colours = [[200, 0, 0], [0, 120, 0], [0, 0, 220]];
    const html = renderPrintHtml(await session(), {}).replace(
      /<section class="slide[^"]*" data-i="(\d)">[\s\S]*?<\/section>/g,
      (_, i: string) => `<section class="slide" data-i="${i}"><div style="width:1279.68px;height:720px;background:rgb(${colours[Number(i)].join(",")})"></div></section>`,
    );
    const pngs = await printHtmlToPngs(BROWSER!, html);
    expect(pngs.length).toBe(3);
    pngs.forEach((png, i) => {
      const { at } = decodePng(png);
      for (const [x, y] of [[0, 0], [1919, 0], [0, 1079], [1919, 1079], [960, 540], [1919, 540], [960, 1079]]) expect(at(x, y)).toEqual(colours[i]);
    });
  }, 60_000);

  it("the MCP tool writes the ZIP under --root and returns the path", async () => {
    const root = mkdtempSync(join(tmpdir(), "slidecraft-png-test-"));
    temps.push(root);
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "t", version: "0" });
    await Promise.all([buildServer(await session(MD, root)).connect(b), client.connect(a)]);
    const r = (await client.callTool({ name: "export_png", arguments: { filename: "deck.zip" } })) as { content: { text: string }[] };
    const out = JSON.parse(r.content[0].text) as { path: string };
    expect(out).toMatchObject({ slides: 3, width: 1920, height: 1080, skipped: [] });
    expect(existsSync(fileURLToPath(out.path))).toBe(true);
    await client.close();
  }, 60_000);
});
