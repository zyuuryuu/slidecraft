/**
 * pdf-export.ts — `export_pdf`: the open deck as PDF bytes, one slide per page with selectable text.
 *
 * No drawing of its own (R8): every page is slide-raster's renderSlideBody (the markup the preview, 🌐 HTML and
 * get_slide_image draw), wrapped by the HTML export's assembleHtmlDeck (its print CSS makes one slide one page) and
 * printed by pdf-print. Speaker notes are not in the PDF, as they are not on the slides.
 *
 * Also the `--print-pdf` mode of cli.cjs: the desktop app hands over the HTML its own 🌐 HTML export builds (non-native
 * Mermaid and the Japanese fonts included, which only the webview can prepare) on stdin and gets one JSON line back.
 */
import { randomBytes } from "node:crypto";
import type { Readable } from "node:stream";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { assembleHtmlDeck } from "../engine/html-shell";
import { deckTitle } from "../engine/md-serializer";
import { embeddedFontsFor } from "./font-subset-node";
import { persistScopedOrBase64 } from "./fs-scope";
import { inline, type AssertDeliverable } from "./deliver";
import { GuardError, guardEnvelope } from "./guard-errors";
import { printHtmlToPdf } from "./pdf-print";
import { missingFigures, withoutUnconvertibleMermaid, requireLoaded, type Session } from "./session";
import { preparedDeck, renderSlideBody, requireBrowser, stageOf } from "./slide-raster";
import { run } from "./tool-result";

/** The deck as the printable HTML document (exported for tests: everything but the browser). */
export function renderPrintHtml(session: Session, env: NodeJS.ProcessEnv = process.env): string {
  const p = preparedDeck(session);
  const bodies = p.prepared.slides.map((_, i) => renderSlideBody(p, i));
  return assembleHtmlDeck(bodies, {
    title: deckTitle(p.prepared),
    ...stageOf(p.template),
    cspNonce: randomBytes(16).toString("hex"),
    embeddedFonts: embeddedFontsFor(bodies, p.template, env, true),
  });
}

export async function exportPdfBytes(
  s: Session,
  onUnsupportedMermaid: "reject" | "skip" = "reject",
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ bytes: Uint8Array; pages: number; skipped: number[] }> {
  const { deck, skipped } = withoutUnconvertibleMermaid(requireLoaded(s).deck, onUnsupportedMermaid);
  const browserPath = requireBrowser(env);
  const bytes = await printHtmlToPdf(browserPath, renderPrintHtml({ ...s, deck }, env), { env });
  return { bytes, pages: deck.slides.length, skipped };
}

export function registerPdfTool(tool: McpServer["registerTool"], sessionOf: (extra: unknown, docId?: string) => Session, doc: { docId: z.ZodOptional<z.ZodString> }, assertDeliverable: AssertDeliverable): void {
  tool(
    "export_pdf",
    {
      description: "deck を PDF に書き出す（1 スライド 1 ページ・文字は選択可・ローカル Chrome/Edge 要）。戻りと filename は export_pptx と同じ",
      inputSchema: { onUnsupportedMermaid: z.enum(["reject", "skip"]).optional(), filename: z.string().optional().describe("拡張子 .pdf 必須"), ...inline, ...doc },
    },
    (a, extra) =>
      run(async () => {
        const s = sessionOf(extra, a.docId);
        assertDeliverable(s, a);
        const { bytes, pages, skipped } = await exportPdfBytes(s, a.onUnsupportedMermaid);
        return { ...persistScopedOrBase64(s, bytes, "pdf", a.filename), pages, skipped, ...missingFigures(requireLoaded(s).deck) };
      }),
  );
}

/** One line of JSON on stdout — the desktop app parses it (src/ipc/print-pdf.ts). */
export type PrintReply = { ok: true; dataBase64: string } | { ok: false; error: string; code?: string };

/** HTML on stdin → the file `make` builds from it, as a PrintReply. Never throws. */
export async function replyFromStdin(input: Readable, env: NodeJS.ProcessEnv, make: (browserPath: string, html: string) => Promise<Uint8Array>): Promise<PrintReply> {
  try {
    const browserPath = requireBrowser(env); // before reading megabytes: the usual failure answers at once
    const chunks: Buffer[] = [];
    for await (const c of input) chunks.push(c as Buffer);
    const html = Buffer.concat(chunks).toString("utf8");
    if (!html.trim()) throw new GuardError("書き出す HTML が空です", "missing-input");
    return { ok: true, dataBase64: Buffer.from(await make(browserPath, html)).toString("base64") };
  } catch (e) {
    return e instanceof GuardError ? guardEnvelope(e) : { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** `cli.cjs --print-pdf`: HTML on stdin → the PDF. */
export const printPdfFromStdin = (input: Readable, env: NodeJS.ProcessEnv = process.env): Promise<PrintReply> =>
  replyFromStdin(input, env, (browserPath, html) => printHtmlToPdf(browserPath, html, { env }));
