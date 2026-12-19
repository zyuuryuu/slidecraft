/**
 * browser.mjs — Playwright plumbing: launch, and pixel work done in a blank page's <canvas> so no
 * PNG library is needed (tier 2 diff, tier 4 crop + downscale).
 *
 * Browser choice: VCHECK_BROWSER (explicit path) → SLIDECRAFT_BROWSER → Playwright's own Chromium
 * (if `npx playwright install chromium` was run) → system Chrome (channel "chrome").
 */
import { chromium } from "@playwright/test";
import { existsSync } from "node:fs";
import { maskToRegions, cropLayout } from "./regions.mjs";

export async function launch() {
  const explicit = process.env.VCHECK_BROWSER || process.env.SLIDECRAFT_BROWSER;
  if (explicit) {
    if (!existsSync(explicit)) throw new Error(`browser not found at VCHECK_BROWSER=${explicit}`);
    return chromium.launch({ executablePath: explicit });
  }
  try {
    return await chromium.launch();
  } catch (e) {
    try {
      return await chromium.launch({ channel: "chrome" });
    } catch {
      throw new Error(`no browser: run \`npx playwright install chromium\` or set VCHECK_BROWSER (${String(e).split("\n")[0]})`);
    }
  }
}

/** A blank page used as a pixel workbench. */
export async function workbench(browser) {
  const page = await browser.newPage();
  await page.setContent("<!doctype html><body></body>");
  return page;
}

/**
 * Compare two PNGs (Buffers). Returns size, changed-pixel ratio and merged change regions.
 * threshold: per-channel delta treated as noise (anti-aliasing); cell: grid size for clustering;
 * minCellPixels: changed pixels a cell needs before it counts (drops isolated speckles).
 */
export async function diffPng(page, basePng, curPng, { threshold = 32, cell = 16, minCellPixels = 6, maxRegions = 4 } = {}) {
  const r = await page.evaluate(async ({ a, b, threshold, cell, minCellPixels }) => {
    const load = async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = new OffscreenCanvas(img.width, img.height);
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      return { w: img.width, h: img.height, d: g.getImageData(0, 0, img.width, img.height).data };
    };
    const A = await load(a), B = await load(b);
    if (A.w !== B.w || A.h !== B.h) return { sizeMismatch: true, base: [A.w, A.h], cur: [B.w, B.h] };
    const cols = Math.ceil(A.w / cell), rows = Math.ceil(A.h / cell);
    const counts = new Uint32Array(cols * rows);
    let changed = 0;
    for (let y = 0; y < A.h; y++) {
      for (let x = 0; x < A.w; x++) {
        const i = (y * A.w + x) * 4;
        const dd = Math.max(Math.abs(A.d[i] - B.d[i]), Math.abs(A.d[i + 1] - B.d[i + 1]), Math.abs(A.d[i + 2] - B.d[i + 2]), Math.abs(A.d[i + 3] - B.d[i + 3]));
        if (dd > threshold) { changed++; counts[((y / cell) | 0) * cols + ((x / cell) | 0)]++; }
      }
    }
    const mask = Array.from(counts, (n) => (n >= minCellPixels ? 1 : 0));
    return { w: A.w, h: A.h, changed, cols, rows, mask };
  }, { a: basePng.toString("base64"), b: curPng.toString("base64"), threshold, cell, minCellPixels });
  if (r.sizeMismatch) return { sizeMismatch: true, base: r.base, cur: r.cur, ratio: 1, regions: [{ x: 0, y: 0, w: r.cur[0], h: r.cur[1], cells: 0 }] };
  const regions = maskToRegions(Uint8Array.from(r.mask), r.cols, r.rows, cell, { width: r.w, height: r.h, maxRegions });
  return { w: r.w, h: r.h, ratio: r.changed / (r.w * r.h), changedPixels: r.changed, regions };
}

/**
 * Tier 4: one small PNG per region — baseline and current crops together (stacked for wide regions,
 * side by side otherwise, magenta separator), downscaled so the long edge ≤ maxEdge.
 * Returns [{png: Buffer, w, h, stacked}] (w/h = the PNG's size, for token accounting).
 */
export async function cropRegions(page, basePng, curPng, regions, { maxEdge = 768 } = {}) {
  const layouts = regions.map((r) => cropLayout(r.w, r.h, maxEdge));
  const out = await page.evaluate(async ({ a, b, regions, layouts }) => {
    const load = async (b64) => { const i = new Image(); i.src = `data:image/png;base64,${b64}`; await i.decode(); return i; };
    const A = await load(a), B = await load(b);
    const res = [];
    for (let k = 0; k < regions.length; k++) {
      const r = regions[k], { stacked, scale: s, sep } = layouts[k];
      const cw = Math.max(1, Math.round(r.w * s)), ch = Math.max(1, Math.round(r.h * s)), gap = Math.max(2, Math.round(sep * s));
      const W = stacked ? cw : 2 * cw + gap, H = stacked ? 2 * ch + gap : ch;
      const c = new OffscreenCanvas(W, H);
      const g = c.getContext("2d");
      g.fillStyle = "#ff00ff"; // separator colour: unmistakably not content
      g.fillRect(0, 0, W, H);
      g.imageSmoothingQuality = "high";
      g.drawImage(A, r.x, r.y, r.w, r.h, 0, 0, cw, ch);
      g.drawImage(B, r.x, r.y, r.w, r.h, stacked ? 0 : cw + gap, stacked ? ch + gap : 0, cw, ch);
      const buf = new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      res.push({ b64: btoa(bin), w: W, h: H, stacked });
    }
    return res;
  }, { a: basePng.toString("base64"), b: curPng.toString("base64"), regions, layouts });
  return out.map((o) => ({ png: Buffer.from(o.b64, "base64"), w: o.w, h: o.h, stacked: o.stacked }));
}

/** PNG size from the IHDR chunk (no decode). */
export function pngSize(buf) {
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
