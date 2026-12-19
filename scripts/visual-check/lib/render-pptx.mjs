/**
 * render-pptx.mjs — optional tier 2 input for PPTX: rasterize slides with LibreOffice (soffice →
 * PDF) + poppler (pdftoppm → PNG). Uses only what is already installed; never installs anything.
 * LibreOffice's rendering is not PowerPoint's — use it to catch regressions between two of OUR
 * outputs (baseline vs current), not to judge absolute fidelity.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const has = (cmd) => { try { execFileSync("which", [cmd], { stdio: "ignore" }); return true; } catch { return false; } };
export const canRenderPptx = () => (has("soffice") || has("libreoffice")) && has("pdftoppm");

/** @returns {Buffer[]} one PNG per slide, width px (default 1280 → 13.33in at 96dpi) */
export function renderPptx(file, { width = 1280 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "vcheck-"));
  try {
    copyFileSync(file, join(dir, "deck.pptx"));
    const bin = has("soffice") ? "soffice" : "libreoffice";
    execFileSync(bin, ["--headless", `-env:UserInstallation=file://${join(dir, "profile")}`, "--convert-to", "pdf", "--outdir", dir, join(dir, "deck.pptx")], { stdio: "ignore", timeout: 120_000 });
    execFileSync("pdftoppm", ["-png", "-scale-to-x", String(width), "-scale-to-y", "-1", join(dir, "deck.pdf"), join(dir, "s")], { stdio: "ignore", timeout: 120_000 });
    return readdirSync(dir).filter((f) => /^s-\d+\.png$/.test(f)).sort((a, b) => parseInt(a.slice(2)) - parseInt(b.slice(2))).map((f) => readFileSync(join(dir, f)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
