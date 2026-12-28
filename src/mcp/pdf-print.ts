/**
 * pdf-print.ts — print one self-contained HTML document to PDF, or photograph its slides as PNGs, with the browser the
 * machine already has. The ONE step behind the MCP `export_pdf` / `export_png` tools and the desktop app's 📕 PDF /
 * 🖼 PNG (via `cli.cjs --print-pdf` / `--print-png`) (R8). The HTML is the same document 🌐 HTML exports, whose print
 * CSS lays out one slide per page.
 *
 * Browser discovery and the confinement flags are slide-raster's (#109: system Chrome/Edge only, never downloaded or
 * bundled; disposable profile; dead network). Printing goes over the browser's debugging pipe (browser-pipe) rather than `--print-to-pdf <file>`:
 *  - the document is set into about:blank, so whatever the HTML says it has no file:// origin and cannot pull a
 *    local file into the PDF (the HTML may come from the app's webview, which must not gain a file-read port);
 *  - every embedded font is loaded before printing, instead of guessing with a time budget;
 *  - scripts never run in the page.
 */
import { attachPage, startPipedBrowser, type Output, type Page } from "./browser-pipe";

/** Below the MCP SDK's default 60 s client timeout, so a hang ends as a modeled error. */
const PRINT_TIMEOUT_MS = 50_000;

/** Full HD: the size a 16:9 display or video shows 1:1 (1.5× the 1280×720 stage). */
export const PNG_W = 1920;
export const PNG_H = 1080;
const STAGE_W = 1280;
const STAGE_H = 720;

type DrawOptions = { timeoutMs?: number; env?: NodeJS.ProcessEnv };

/** Run the user's browser once over `html`, laid out for print media. Any failure is a modeled GuardError (never an
 *  empty result). */
async function drawInBrowser<T>(browserPath: string, html: string, output: Output, opts: DrawOptions, draw: (page: Page) => Promise<T>): Promise<T> {
  const browser = startPipedBrowser(browserPath, opts.env ?? process.env, "slidecraft-pdf-");
  const work = async () => {
    const { targetId } = (await browser.send("Target.createTarget", { url: "about:blank" })) as { targetId: string };
    const { page, setHtml } = await attachPage(browser.send, targetId);
    await page("Emulation.setEmulatedMedia", { media: "print" });
    await setHtml(html);
    return draw(page);
  };
  let drawn = false;
  try {
    const result = await browser.guard(work(), output, opts.timeoutMs ?? PRINT_TIMEOUT_MS);
    drawn = true;
    return result;
  } finally {
    await browser.close(drawn ? "quit" : "kill");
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
