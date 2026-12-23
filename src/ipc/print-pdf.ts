/**
 * print-pdf.ts — turn the exported HTML document into a PDF, or into a ZIP of slide PNGs. Desktop: the Rust commands
 * `print_pdf` / `print_png` run the bundled server's `--print-pdf` / `--print-png` (src/mcp/pdf-export.ts, png-export.ts),
 * which draw with the user's own Chrome/Edge, and the bytes come back for the Save dialog. Plain browser (dev / demo):
 * the page can do neither itself, so the PDF opens its print dialog and the PNG export is not offered.
 */
import type { PrintReply } from "../mcp/pdf-export";
import { runningInTauri } from "./commands";

export type PrintResult = { kind: "file"; bytes: Uint8Array } | { kind: "noBrowser" };
export type PrintPdfResult = PrintResult | { kind: "dialog" };

/** The reply line → result. Throws with the reason for every failure except the missing browser (which has guidance). */
export function readPrintReply(line: string): PrintResult {
  const reply = JSON.parse(line) as PrintReply;
  if (!reply.ok) {
    if (reply.code === "browser-not-found") return { kind: "noBrowser" };
    throw new Error(reply.error);
  }
  return { kind: "file", bytes: Uint8Array.from(atob(reply.dataBase64), (c) => c.charCodeAt(0)) };
}

async function printOnDesktop(command: "print_pdf" | "print_png", html: string): Promise<PrintResult> {
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    return readPrintReply(await invoke<string>(command, { html }));
  } catch (e) {
    throw e instanceof Error ? e : new Error(String(e)); // a Rust Err arrives as a bare string
  }
}

/** Every slide as a numbered PNG, in one ZIP. Desktop only. */
export const printHtmlAsPngZip = (html: string): Promise<PrintResult> => printOnDesktop("print_png", html);

export async function printHtmlAsPdf(html: string): Promise<PrintPdfResult> {
  if (runningInTauri()) return printOnDesktop("print_pdf", html);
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
