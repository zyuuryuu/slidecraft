/**
 * ocr.mjs — tier 3 (optional): read text out of a crop when no structure exists for it (e.g. text
 * inside a rendered chart image). Runs only if `tesseract` is already on PATH; this tool never
 * installs it (installing Tesseract needs the owner's approval in projects that gate new software).
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function hasOcr() {
  try { execFileSync("which", ["tesseract"], { stdio: "ignore" }); return true; } catch { return false; }
}

/** @param {Buffer} png @returns {string|null} recognized text, or null when OCR is unavailable */
export function ocrPng(png, lang = process.env.VCHECK_OCR_LANG || "jpn+eng") {
  if (!hasOcr()) return null;
  const dir = mkdtempSync(join(tmpdir(), "vcheck-ocr-"));
  try {
    const f = join(dir, "crop.png");
    writeFileSync(f, png);
    return execFileSync("tesseract", [f, "-", "-l", lang], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60_000 }).trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
