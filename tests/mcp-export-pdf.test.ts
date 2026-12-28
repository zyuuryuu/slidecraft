/**
 * mcp-export-pdf.test.ts — `export_pdf` and `--print-pdf`: the deck as a PDF, one slide per page, selectable text.
 *  - the printed document is the shared slide markup in the HTML export's shell (no second drawing);
 *  - failures are never silent: no browser, Mermaid that cannot be drawn, a browser that will not start / prints nothing;
 *  - the HTML has no file:// origin, so it cannot pull a local file into the PDF, and its scripts do not run.
 * Real-browser cases stay out of the required CI job (#281), as in mcp-slide-image.test.ts.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inflateSync } from "node:zlib";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { readPrintReply } from "../src/ipc/print-pdf";
import { assembleHtmlDeck } from "../src/engine/html-shell";
import { exportPdfBytes, printPdfFromStdin, renderPrintHtml } from "../src/mcp/pdf-export";
import { printHtmlToPdf } from "../src/mcp/pdf-print";
import { buildServer } from "../src/mcp/server";
import { createSession, newProject, type Session } from "../src/mcp/session";
import { findBrowser, preparedDeck, renderSlideBody } from "../src/mcp/slide-raster";

const TEMPLATE = resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx");
const MD = "# 四半期経営レビュー\n> 経営企画部\n\n---\n\n# 現状分析\n\n- 売上高は前年比120%で推移\n\n<!-- note: 口頭だけの補足 -->\n\n---\n\n# 体制\n\n```mermaid\nclassDiagram\nA <|-- B\n```";
const SANKEY = "# 流れ\n\n```mermaid\nsankey-beta\nA,B,10\n```";

const IS_CI = process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true";
const BROWSER = findBrowser()?.path;
const REAL_BROWSER = !!BROWSER && (!IS_CI || process.env.SLIDECRAFT_E2E_BROWSER === "1");
const AS_ROOT = process.getuid?.() === 0;

let template: Uint8Array;
beforeAll(() => {
  template = new Uint8Array(readFileSync(TEMPLATE));
  if (AS_ROOT) vi.stubEnv("SLIDECRAFT_BROWSER_NO_SANDBOX", "1");
});
const temps: string[] = [];
afterEach(() => temps.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), "slidecraft-pdf-test-"));
  temps.push(d);
  return d;
}

async function session(md = MD, root: string | null = null): Promise<Session> {
  const s = createSession(root);
  await newProject(s, template, md);
  return s;
}
const NO_BROWSER = { SLIDECRAFT_BROWSER_CANDIDATES: "/nonexistent/a" } as NodeJS.ProcessEnv;

/** Page count and page boxes, from the PDF's objects (object streams inflated). */
function pages(pdf: Uint8Array): { count: number; boxes: string[] } {
  const raw = Buffer.from(pdf).toString("latin1");
  let text = raw;
  for (const m of raw.matchAll(/\/Type\s*\/ObjStm[\s\S]*?stream\r?\n([\s\S]*?)endstream/g)) text += inflateSync(Buffer.from(m[1], "latin1")).toString("latin1");
  return { count: (text.match(/\/Type\s*\/Page\b/g) ?? []).length, boxes: [...text.matchAll(/\/MediaBox\s*\[([^\]]+)\]/g)].map((m) => m[1].trim()) };
}

describe("the printed document", () => {
  it("is every slide's shared markup in the HTML export's shell, titled after the deck, without the notes", async () => {
    const s = await session();
    const html = renderPrintHtml(s, {});
    const p = preparedDeck(s);
    for (let i = 0; i < 3; i++) expect(html).toContain(`data-i="${i}">${renderSlideBody(p, i)}</section>`);
    expect(html).toContain("<title>四半期経営レビュー</title>");
    expect(html).toMatch(/@page\{size:1280px 720px;margin:0\}/);
    // Static weights: a variable font would become Type 3 (glyph drawings) in the PDF.
    expect([...html.matchAll(/@font-face\{[^}]*?font-weight:([^;]+);/g)].map((m) => m[1])).toEqual(["400", "700"]);
    expect(html).not.toContain("口頭だけの補足");
  });
});

describe("never-silent failures", () => {
  it("no Chrome/Edge → browser-not-found, from the tool path and from --print-pdf", async () => {
    await expect(exportPdfBytes(await session(), "reject", NO_BROWSER)).rejects.toMatchObject({ code: "browser-not-found" });
    const reply = await printPdfFromStdin(Readable.from([Buffer.from("<p>x</p>")]), NO_BROWSER);
    expect(reply).toMatchObject({ ok: false, code: "browser-not-found" });
    expect(readPrintReply(JSON.stringify(reply))).toEqual({ kind: "noBrowser" });
  });

  it("Mermaid that would vanish is rejected before any browser starts", async () => {
    await expect(exportPdfBytes(await session(SANKEY), "reject", NO_BROWSER)).rejects.toThrow(/変換不能な Mermaid/);
  });

  it("a browser that exits, cannot start, or hangs is a modeled error", async () => {
    await expect(printHtmlToPdf("/bin/false", "<p>x</p>")).rejects.toMatchObject({ code: "pdf-failed" });
    await expect(printHtmlToPdf("/nonexistent/browser", "<p>x</p>")).rejects.toMatchObject({ code: "browser-launch-failed" });
    const hang = join(tempDir(), "hang.sh");
    writeFileSync(hang, "#!/bin/sh\nexec sleep 30\n", { mode: 0o755 });
    await expect(printHtmlToPdf(hang, "<p>x</p>", { timeoutMs: 300 })).rejects.toMatchObject({ code: "raster-timeout" });
  });

  it("empty input is refused, and any other failure reaches the app with its reason", async () => {
    const reply = await printPdfFromStdin(Readable.from([Buffer.from(" ")]), { SLIDECRAFT_BROWSER: process.execPath } as NodeJS.ProcessEnv);
    expect(reply).toMatchObject({ ok: false, code: "missing-input" });
    expect(() => readPrintReply(JSON.stringify(reply))).toThrow("書き出す HTML が空です");
  });
});

describe.skipIf(!REAL_BROWSER)("real browser", () => {
  it("prints one 13.33×7.5in page per slide with the text selectable", async () => {
    const { bytes, pages: n, skipped } = await exportPdfBytes(await session());
    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe("%PDF-");
    const p = pages(bytes);
    expect({ n, skipped, count: p.count }).toEqual({ n: 3, skipped: [], count: 3 });
    for (const b of p.boxes) expect(b).toMatch(/^0 0 960(\.0+)? 540(\.0+)?$/);
    const text = Buffer.from(bytes).toString("latin1");
    expect(text).toMatch(/\/ToUnicode/); // glyph → character map = selectable, searchable
    expect(text).toMatch(/\/BaseFont\s*\/[A-Z]{6}\+NotoSansJP/);
  }, 60_000);

  it("a circle running past the bottom edge keeps its shape (#1095)", async () => {
    const circle = '<div style="position:absolute;left:800px;top:420px;width:400px;height:400px;border-radius:50%;background:#f80"></div>';
    const card = `<div style="position:relative;width:1280px;height:720px;overflow:hidden">${circle}</div>`;
    const pdf = await printHtmlToPdf(BROWSER!, assembleHtmlDeck([card, card], { stageW: 1280, stageH: 720, title: "t" }));
    expect(pages(pdf).count).toBe(2);
    // The circle is the only curve on a page: its Bézier end points must span as far down as across.
    const ratios: number[] = [];
    for (const m of Buffer.from(pdf).toString("latin1").matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
      let ops: string;
      try { ops = inflateSync(Buffer.from(m[1], "latin1")).toString("latin1"); } catch { continue; }
      const ends = [...ops.matchAll(/([-\d.]+) ([-\d.]+) c$/gm)].map((c) => [Number(c[1]), Number(c[2])]);
      const span = (k: number) => Math.max(...ends.map((e) => e[k])) - Math.min(...ends.map((e) => e[k]));
      if (ends.length) ratios.push(span(1) / span(0));
    }
    expect(ratios.length).toBe(2);
    for (const r of ratios) expect(r).toBeCloseTo(1, 2);
  }, 60_000);

  it("skip drops the undrawable figure and reports its slide", async () => {
    const r = await exportPdfBytes(await session(SANKEY), "skip");
    expect(r.skipped).toEqual([0]);
    expect(pages(r.bytes).count).toBe(1);
  }, 60_000);

  it("the document reaches neither local files nor the network, and its scripts do not run", async () => {
    let hits = 0;
    const server = createServer((_, res) => (hits++, res.end())).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    const secret = join(tempDir(), "secret.html");
    writeFileSync(secret, Array.from({ length: 5 }, () => '<div style="break-after:page">secret</div>').join(""));
    const file = pathToFileURL(secret).href;
    const tall = join(tempDir(), "tall.svg");
    writeFileSync(tall, '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="5000"/>');
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const more = '<div style="break-before:page">more</div>'.repeat(5);
    // A document that loaded the tall image, moved to the local file, or ran the script would have more than one page.
    const html = `<p>one</p><img src="${pathToFileURL(tall).href}"><img src="${url}"><script>document.body.innerHTML=${JSON.stringify(more)}</script><meta http-equiv="refresh" content="0;url=${file}">`;
    const pdf = await printHtmlToPdf(BROWSER!, html);
    server.close();
    expect(pages(pdf).count).toBe(1);
    expect(hits).toBe(0);
  }, 60_000);

  it("the MCP tool writes under --root and returns the path", async () => {
    const root = tempDir();
    const s = await session(MD, root);
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "t", version: "0" });
    await Promise.all([buildServer(s).connect(b), client.connect(a)]);
    const r = (await client.callTool({ name: "export_pdf", arguments: { filename: "deck.pdf" } })) as { content: { text: string }[] };
    const out = JSON.parse(r.content[0].text) as { path: string; pages: number; skipped: number[] };
    expect(out).toMatchObject({ pages: 3, skipped: [] });
    expect(existsSync(fileURLToPath(out.path))).toBe(true);
    await client.close();
  }, 60_000);
});
