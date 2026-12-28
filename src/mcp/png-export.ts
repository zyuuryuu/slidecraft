/**
 * png-export.ts — `export_png`: every slide of the open deck as a numbered PNG (1920×1080 for 16:9), all in one ZIP.
 *
 * The PDF export's sibling (R8): the same printable document (pdf-export's renderPrintHtml), opened by the same confined
 * browser run (pdf-print), photographed slide by slide instead of printed. One ZIP keeps it one operation: one Save
 * dialog, one file under --root, and never a folder where older pictures could be overwritten.
 *
 * Also the `--print-png` mode of cli.cjs, the desktop app's 🖼 PNG (HTML on stdin, one JSON line back).
 */
import type { Readable } from "node:stream";
import type { McpServer } from "@modelcontextprotocol/server";
import JSZip from "jszip";
import { z } from "zod";
import { persistScopedOrBase64 } from "./fs-scope";
import { inline, type AssertDeliverable } from "./deliver";
import { GuardError } from "./guard-errors";
import { renderPrintHtml, replyFromStdin, type PrintReply } from "./pdf-export";
import { pngSize, printHtmlToPngs } from "./pdf-print";
import { missingFigures, withoutUnconvertibleMermaid, requireLoaded, type Session } from "./session";
import { requireBrowser } from "./slide-raster";
import { run } from "./tool-result";

/** slide-01.png … — padded so that sorting by name is slide order. */
export function slideFileNames(count: number): string[] {
  const digits = Math.max(2, String(count).length);
  return Array.from({ length: count }, (_, i) => `slide-${String(i + 1).padStart(digits, "0")}.png`);
}

async function zipPngs(pngs: Uint8Array[]): Promise<Uint8Array> {
  const zip = new JSZip();
  slideFileNames(pngs.length).forEach((name, i) => zip.file(name, pngs[i]));
  return zip.generateAsync({ type: "uint8array" }); // stored as is: PNG is already compressed
}

export async function exportPngZip(
  s: Session,
  onUnsupportedMermaid: "reject" | "skip" = "reject",
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ bytes: Uint8Array; slides: number; width: number; height: number; skipped: number[] }> {
  const { deck, skipped } = withoutUnconvertibleMermaid(requireLoaded(s).deck, onUnsupportedMermaid);
  const browserPath = requireBrowser(env);
  const html = renderPrintHtml({ ...s, deck }, env);
  const pngs = await printHtmlToPngs(browserPath, html, { env });
  return { bytes: await zipPngs(pngs), slides: pngs.length, ...pngSize(html), skipped };
}

/** The MCP TypeScript SDK client drops a stdio connection whose line passes 10MB (#833); pictures get there quickly. */
const MAX_REPLY_BASE64 = 9_500_000;

/** Without a --root scope the ZIP rides in the reply: refuse one that would cut the connection, and say what works. */
export function assertSendable(root: string | null, byteLength: number): void {
  const base64 = Math.ceil(byteLength / 3) * 4;
  if (root || base64 <= MAX_REPLY_BASE64) return;
  throw new GuardError(
    `画像の ZIP が大きすぎて返せません（base64 で約 ${(base64 / 1e6).toFixed(1)}MB・上限 ${MAX_REPLY_BASE64 / 1e6}MB）。--root 付きで起動するとファイルに書き出せます。1 枚ずつなら get_slide_image、全体を 1 ファイルで渡すなら export_pdf を使ってください。`,
    "scope-not-configured",
  );
}

export function registerPngTool(tool: McpServer["registerTool"], sessionOf: (extra: unknown, docId?: string) => Session, doc: { docId: z.ZodOptional<z.ZodString> }, assertDeliverable: AssertDeliverable): void {
  tool(
    "export_png",
    {
      description: "全スライドを 1 枚ずつ PNG（1920×1080）にし、連番の ZIP 1 つに書き出す（人に渡す用。見た目の確認は get_deck_image）。要件・戻り・filename は export_pdf と同じ",
      inputSchema: { onUnsupportedMermaid: z.enum(["reject", "skip"]).optional(), filename: z.string().optional().describe("拡張子 .zip 必須"), ...inline, ...doc },
    },
    (a, extra) =>
      run(async () => {
        const s = sessionOf(extra, a.docId);
        assertDeliverable(s, a);
        const { bytes, slides, width, height, skipped } = await exportPngZip(s, a.onUnsupportedMermaid);
        assertSendable(s.root, bytes.length);
        return { ...persistScopedOrBase64(s, bytes, "zip", a.filename), slides, width, height, skipped, ...missingFigures(requireLoaded(s).deck) };
      }),
  );
}

/** `cli.cjs --print-png`: HTML on stdin → the ZIP. */
export const printPngFromStdin = (input: Readable, env: NodeJS.ProcessEnv = process.env): Promise<PrintReply> =>
  replyFromStdin(input, env, async (browserPath, html) => zipPngs(await printHtmlToPngs(browserPath, html, { env })));
