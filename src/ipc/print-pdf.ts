/**
 * print-pdf.ts — turn the exported HTML document into a PDF. Desktop: the Rust command `print_pdf` runs the bundled
 * server's `--print-pdf` (src/mcp/pdf-export.ts), which prints with the user's own Chrome/Edge, and the bytes come back
 * for the Save dialog. Plain browser (dev / demo): the page cannot write a PDF itself, so its print dialog opens.
 */
import type { PrintPdfReply } from "../mcp/pdf-export";
import { runningInTauri } from "./commands";

export type PrintPdfResult = { kind: "pdf"; bytes: Uint8Array } | { kind: "noBrowser" } | { kind: "dialog" };

/** The reply line → result. Throws with the reason for every failure except the missing browser (which has guidance). */
export function readPrintReply(line: string): PrintPdfResult {
  const reply = JSON.parse(line) as PrintPdfReply;
  if (!reply.ok) {
    if (reply.code === "browser-not-found") return { kind: "noBrowser" };
    throw new Error(reply.error);
  }
  return { kind: "pdf", bytes: Uint8Array.from(atob(reply.pdfBase64), (c) => c.charCodeAt(0)) };
}

export async function printHtmlAsPdf(html: string): Promise<PrintPdfResult> {
  if (runningInTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    try {
      return readPrintReply(await invoke<string>("print_pdf", { html }));
    } catch (e) {
      throw e instanceof Error ? e : new Error(String(e)); // a Rust Err arrives as a bare string
    }
  }
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  frame.srcdoc = html;
  await new Promise<void>((resolve) => {
    frame.onload = () => resolve();
    document.body.append(frame);
  });
  const win = frame.contentWindow!;
  await win.document.fonts.ready;
  win.addEventListener("afterprint", () => frame.remove());
  win.print();
  return { kind: "dialog" };
}
