/**
 * pdf-print.ts — print one self-contained HTML document to PDF, or photograph its slides as PNGs, with the browser the
 * machine already has. The ONE step behind the MCP `export_pdf` / `export_png` tools and the desktop app's 📕 PDF /
 * 🖼 PNG (via `cli.cjs --print-pdf` / `--print-png`) (R8). The HTML is the same document 🌐 HTML exports, whose print
 * CSS lays out one slide per page.
 *
 * Browser discovery and the confinement flags are slide-raster's (#109: system Chrome/Edge only, never downloaded or
 * bundled; disposable profile; dead network). Printing goes over the browser's debugging PIPE (two inherited file
 * descriptors — no TCP port that another process could reach) rather than `--print-to-pdf <file>`:
 *  - the document is set into about:blank, so whatever the HTML says it has no file:// origin and cannot pull a
 *    local file into the PDF (the HTML may come from the app's webview, which must not gain a file-read port);
 *  - every embedded font is loaded before printing, instead of guessing with a time budget;
 *  - scripts never run in the page.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import type { Readable, Writable } from "node:stream";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { confinedBrowserArgs } from "./browser-confine";
import { GuardError, type GuardCode } from "./guard-errors";

/** Below the MCP SDK's default 60 s client timeout, so a hang ends as a modeled error. */
const PRINT_TIMEOUT_MS = 50_000;

/** Loads every @font-face and decodes every image (print would otherwise race them). A failed one is not fatal: the
 *  CSS fallback font draws, exactly as in the HTML export. */
const SETTLE = `Promise.allSettled([...[...document.fonts].map((f) => f.load()), ...[...document.images].map((i) => i.decode())]).then(() => document.fonts.ready).then(() => true)`;

/** Full HD: the size a 16:9 display or video shows 1:1 (1.5× the 1280×720 stage). */
export const PNG_W = 1920;
export const PNG_H = 1080;
const STAGE_W = 1280;
const STAGE_H = 720;

type CdpReply = { id?: number; result?: Record<string, unknown>; error?: { message?: string } };

/** Minimal DevTools-protocol client over the pipe: NUL-terminated JSON messages, replies matched by id. */
function cdpOverPipe(input: Writable, output: Readable) {
  const pending = new Map<number, { resolve: (r: Record<string, unknown>) => void; reject: (e: Error) => void }>();
  let nextId = 0;
  let chunks: Buffer[] = [];
  output.on("data", (chunk: Buffer) => {
    let from = 0;
    for (let nul = chunk.indexOf(0); nul !== -1; nul = chunk.indexOf(0, from)) {
      const msg = JSON.parse(Buffer.concat([...chunks, chunk.subarray(from, nul)]).toString("utf8")) as CdpReply;
      chunks = [];
      from = nul + 1;
      const waiter = msg.id === undefined ? undefined : pending.get(msg.id);
      if (!waiter) continue; // an event, not a reply
      pending.delete(msg.id!);
      if (msg.error) waiter.reject(new Error(msg.error.message ?? "DevTools error"));
      else waiter.resolve(msg.result ?? {});
    }
    chunks.push(chunk.subarray(from));
  });
  // A browser that dies mid-print breaks the pipe; the exit handler reports it, so the stream errors stay quiet.
  input.on("error", () => {});
  output.on("error", () => {});
  return (method: string, params: Record<string, unknown> = {}, sessionId?: string) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      input.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });
}

type Page = (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>;

/** Load `html` for print media in a confined page, wait for fonts and images, let `draw` take its output, quit. */
async function drawOverPipe<T>(child: ChildProcess, html: string, draw: (page: Page) => Promise<T>): Promise<T> {
  const send = cdpOverPipe(child.stdio[3] as Writable, child.stdio[4] as Readable);
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = (await send("Target.attachToTarget", { targetId, flatten: true })) as { sessionId: string };
  const page: Page = (method, params) => send(method, params, sessionId);
  await page("Emulation.setScriptExecutionDisabled", { value: true });
  await page("Emulation.setEmulatedMedia", { media: "print" });
  const { frameTree } = (await page("Page.getFrameTree")) as { frameTree: { frame: { id: string } } };
  await page("Page.setDocumentContent", { frameId: frameTree.frame.id, html });
  await page("Runtime.evaluate", { expression: SETTLE, awaitPromise: true });
  const drawn = await draw(page);
  send("Browser.close").catch(() => {}); // a clean exit, so nothing still writes to the profile when it is deleted
  return drawn;
}

/** What is being made, for the messages, and the code of "the browser ran but gave nothing". */
type Output = { what: string; failed: GuardCode };
type DrawOptions = { timeoutMs?: number; env?: NodeJS.ProcessEnv };

/** Run the user's browser once over `html`. Any failure is a modeled GuardError (never an empty result). */
async function drawInBrowser<T>(browserPath: string, html: string, { what, failed }: Output, opts: DrawOptions, draw: (page: Page) => Promise<T>): Promise<T> {
  const timeoutMs = opts.timeoutMs ?? PRINT_TIMEOUT_MS;
  const work = mkdtempSync(join(tmpdir(), "slidecraft-pdf-"));
  const args = [...confinedBrowserArgs(join(work, "profile"), opts.env ?? process.env), "--remote-debugging-pipe", "about:blank"];
  const child = spawn(browserPath, args, { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"], windowsHide: true });
  const exited = new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
    child.once("error", () => resolve());
  });
  let stderr = "";
  child.stderr?.on("data", (d: Buffer) => (stderr = (stderr + d.toString()).slice(-4000)));
  let timer: NodeJS.Timeout | undefined;
  let drawn = false;
  try {
    const result = await Promise.race([
      drawOverPipe(child, html, draw).catch((e: Error) => {
        throw new GuardError(`${what}を作れませんでした（${browserPath}）: ${e.message}`, failed);
      }),
      new Promise<never>((_, reject) => {
        child.once("error", (e) => reject(new GuardError(`ブラウザを起動できませんでした: ${browserPath}（${e.message}）`, "browser-launch-failed")));
        child.once("exit", (code) => {
          const tail = stderr.split("\n").filter(Boolean).slice(-3).join(" / ");
          reject(new GuardError(`${what}を作る前にブラウザが終了しました（${browserPath}・exit ${code ?? "-"}）。${tail ? `ブラウザ出力: ${tail}` : ""}`, failed));
        });
        timer = setTimeout(() => reject(new GuardError(`${what}の作成がタイムアウトしました（${timeoutMs}ms）: ${browserPath}`, "raster-timeout")), timeoutMs);
      }),
    ]);
    drawn = true;
    return result;
  } finally {
    clearTimeout(timer);
    const kill = setTimeout(() => child.kill("SIGKILL"), drawn ? 5000 : 0);
    await exited; // the profile is in use until then (Windows refuses to delete open files)
    clearTimeout(kill);
    try {
      rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // a helper process of a killed browser still holds the throwaway profile: the OS temp cleaner takes it
    }
  }
}

/** Print `html` to PDF bytes, one page per slide. */
export function printHtmlToPdf(browserPath: string, html: string, opts: DrawOptions = {}): Promise<Buffer> {
  return drawInBrowser(browserPath, html, { what: "PDF ", failed: "pdf-failed" }, opts, async (page) => {
    // The page size and margins are the document's own @page rule; tagged = readable by screen readers.
    const { data } = await page("Page.printToPDF", { printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false, generateTaggedPDF: true });
    return Buffer.from(data as string, "base64");
  });
}

/** Stacks the slides (print media already does) and widens each from 13.33in (1279.68px) to the full 1280px, so the
 *  page's white does not shine through the last pixel column. Answers the number of slides. */
const PREPARE_SLIDES = `(() => {
  const slides = [...document.querySelectorAll(".slide")];
  for (const s of slides) {
    s.style.setProperty("transform-origin", "0 0", "important");
    s.style.setProperty("transform", "scaleX(" + ${STAGE_W} / s.getBoundingClientRect().width + ")", "important");
  }
  return slides.length;
})()`;

/** Photograph every slide of `html` as a PNG_W×PNG_H PNG, in slide order. */
export function printHtmlToPngs(browserPath: string, html: string, opts: DrawOptions = {}): Promise<Buffer[]> {
  return drawInBrowser(browserPath, html, { what: "スライドの画像", failed: "raster-failed" }, opts, async (page) => {
    await page("Emulation.setDeviceMetricsOverride", { width: STAGE_W, height: STAGE_H, deviceScaleFactor: PNG_W / STAGE_W, mobile: false });
    const { result } = (await page("Runtime.evaluate", { expression: PREPARE_SLIDES, returnByValue: true })) as { result: { value?: number } };
    if (!result.value) throw new Error("スライドが見つかりません");
    const pngs: Buffer[] = [];
    for (let i = 0; i < result.value; i++) {
      await page("Runtime.evaluate", { expression: `scrollTo(0, ${i * STAGE_H})` });
      const { data } = await page("Page.captureScreenshot", { format: "png" });
      pngs.push(Buffer.from(data as string, "base64"));
    }
    return pngs;
  });
}
