/**
 * pdf-print.ts — print one self-contained HTML document to PDF with the browser the machine already has.
 * The ONE HTML→PDF step (R8): the MCP `export_pdf` tool and the desktop app's 📕 PDF (via `cli.cjs --print-pdf`)
 * both end here, and the HTML is the same document 🌐 HTML exports, whose print CSS lays out one slide per page.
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
import { GuardError } from "./guard-errors";

/** Below the MCP SDK's default 60 s client timeout, so a hang ends as a modeled error. */
const PRINT_TIMEOUT_MS = 50_000;

/** Loads every @font-face and decodes every image (print would otherwise race them). A failed one is not fatal: the
 *  CSS fallback font draws, exactly as in the HTML export. */
const SETTLE = `Promise.allSettled([...[...document.fonts].map((f) => f.load()), ...[...document.images].map((i) => i.decode())]).then(() => document.fonts.ready).then(() => true)`;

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

async function printOverPipe(child: ChildProcess, html: string): Promise<Buffer> {
  const send = cdpOverPipe(child.stdio[3] as Writable, child.stdio[4] as Readable);
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = (await send("Target.attachToTarget", { targetId, flatten: true })) as { sessionId: string };
  const page = (method: string, params?: Record<string, unknown>) => send(method, params, sessionId);
  await page("Emulation.setScriptExecutionDisabled", { value: true });
  await page("Emulation.setEmulatedMedia", { media: "print" });
  const { frameTree } = (await page("Page.getFrameTree")) as { frameTree: { frame: { id: string } } };
  await page("Page.setDocumentContent", { frameId: frameTree.frame.id, html });
  await page("Runtime.evaluate", { expression: SETTLE, awaitPromise: true });
  // The page size and margins are the document's own @page rule; tagged = readable by screen readers.
  const { data } = await page("Page.printToPDF", { printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false, generateTaggedPDF: true });
  send("Browser.close").catch(() => {}); // a clean exit, so nothing still writes to the profile when it is deleted
  return Buffer.from(data as string, "base64");
}

/** Print `html` to PDF bytes. Any failure is a modeled GuardError (never an empty file). */
export async function printHtmlToPdf(browserPath: string, html: string, opts: { timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}): Promise<Buffer> {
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
  let printed = false;
  try {
    const pdf = await Promise.race([
      printOverPipe(child, html).catch((e: Error) => {
        throw new GuardError(`PDF を作れませんでした（${browserPath}）: ${e.message}`, "pdf-failed");
      }),
      new Promise<never>((_, reject) => {
        child.once("error", (e) => reject(new GuardError(`ブラウザを起動できませんでした: ${browserPath}（${e.message}）`, "browser-launch-failed")));
        child.once("exit", (code) => {
          const tail = stderr.split("\n").filter(Boolean).slice(-3).join(" / ");
          reject(new GuardError(`PDF を作る前にブラウザが終了しました（${browserPath}・exit ${code ?? "-"}）。${tail ? `ブラウザ出力: ${tail}` : ""}`, "pdf-failed"));
        });
        timer = setTimeout(() => reject(new GuardError(`PDF の作成がタイムアウトしました（${timeoutMs}ms）: ${browserPath}`, "raster-timeout")), timeoutMs);
      }),
    ]);
    printed = true;
    return pdf;
  } finally {
    clearTimeout(timer);
    const kill = setTimeout(() => child.kill("SIGKILL"), printed ? 5000 : 0);
    await exited; // the profile is in use until then (Windows refuses to delete open files)
    clearTimeout(kill);
    try {
      rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // a helper process of a killed browser still holds the throwaway profile: the OS temp cleaner takes it
    }
  }
}
