#!/usr/bin/env node
/**
 * vcheck — visual checks in cost order, so an AI looks at pixels only where something changed.
 *
 *   tier 1  structure as text   (PPTX XML / accessibility snapshot)        no image tokens
 *   tier 2  pixel diff vs baseline (Playwright canvas, no AI)               no image tokens
 *   tier 3  OCR of changed regions (only if tesseract is installed)         no image tokens
 *   tier 4  changed regions cropped + downscaled → the only images to view  few image tokens
 *
 * Usage (run from the repo root; state lives in --dir, default .vcheck/):
 *   node scripts/visual-check/vcheck.mjs ui   <url>  --name <id> [--update] [--viewport 1280x720]
 *        [--storage k=v,k=v] [--setup <recipe.mjs>] [--selector body] [--wait-for <css>]
 *        [--css "<style>"] [--mask <css>,<css>] [--full-page] [--ocr]
 *   node scripts/visual-check/vcheck.mjs pptx <file> --name <id> [--update] [--render] [--ocr]
 *   node scripts/visual-check/vcheck.mjs report
 *
 * stdout is the AI-facing report: short text plus the paths of any crops worth opening.
 * Exit code: 0 PASS/BASELINE, 1 something to look at (STRUCT/LOOK/FINDINGS), 2 usage or runtime error.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { extractDeck } from "./lib/pptx-structure.mjs";
import { checkDeck, formatDeck, diffDecks } from "./lib/pptx-checks.mjs";
import { ariaText, lineDiff } from "./lib/ui-structure.mjs";
import { launch, workbench, diffPng, cropRegions, pngSize } from "./lib/browser.mjs";
import { canRenderPptx, renderPptx } from "./lib/render-pptx.mjs";
import { hasOcr, ocrPng } from "./lib/ocr.mjs";
import { imageTokens, textTokens } from "./lib/tokens.mjs";
import { appendLedger, readLedger, summarize } from "./lib/ledger.mjs";

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = { _: [] };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith("--")) { opts._.push(a); continue; }
    const k = a.slice(2);
    const next = rest[i + 1];
    if (next === undefined || next.startsWith("--")) opts[k] = true; else { opts[k] = next; i++; }
  }
  return { cmd, opts };
}

const lines = [];
const say = (s = "") => lines.push(s);

/** Tier 2–4 over (baseline, current) PNG pairs. Returns image tokens spent and the verdict input. */
async function pixelTiers(page, pairs, outDir, o) {
  let imgTok = 0, crops = 0, tier = 2;
  rmSync(outDir, { recursive: true, force: true });
  for (const { label, base, cur } of pairs) {
    const d = await diffPng(page, base, cur, o);
    if (d.sizeMismatch) { say(`${label}: size ${d.base.join("x")} → ${d.cur.join("x")} (re-baseline or check viewport)`); }
    if (!d.regions.length) continue;
    if (!d.sizeMismatch) say(`${label}: ${(d.ratio * 100).toFixed(2)}% pixels changed in ${d.regions.length} region(s)`);
    if (d.sizeMismatch) continue;
    const imgs = await cropRegions(page, base, cur, d.regions, o);
    mkdirSync(outDir, { recursive: true });
    imgs.forEach((im, k) => {
      const r = d.regions[k];
      const f = join(outDir, `${label}-r${k + 1}.png`);
      writeFileSync(f, im.png);
      let line = `  r${k + 1} @${r.x},${r.y} ${r.w}x${r.h}px → ${f} (${im.w}x${im.h}, ${im.stacked ? "top=baseline bottom=current" : "left=baseline right=current"})`;
      if (o.ocr) {
        tier = Math.max(tier, 3);
        const txt = ocrPng(im.png);
        line += txt === null ? " [ocr unavailable]" : ` ocr="${txt.replace(/\s+/g, " ").slice(0, 80)}"`;
      }
      say(line);
      imgTok += imageTokens(im.w, im.h);
      crops++;
    });
  }
  if (crops) tier = 4;
  return { imgTok, crops, tier };
}

async function cmdUi(opts, dir) {
  const url = opts._[0];
  const name = opts.name;
  if (!url || !name) throw new Error("usage: ui <url> --name <id>");
  const [vw, vh] = String(opts.viewport ?? "1280x720").split("x").map(Number);
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
    if (opts.storage) {
      // localStorage seeds (k=v,k=v) set before any page script runs — e.g. skip a first-run panel
      const kv = String(opts.storage).split(",").map((p) => p.split("="));
      await page.addInitScript((pairs) => { for (const [k, v] of pairs) localStorage.setItem(k, v ?? ""); }, kv);
    }
    await page.goto(url, { waitUntil: "networkidle" });
    if (opts.setup) {
      // a recipe module (export default async (page) => {}) that drives the app to the state to check
      const mod = await import(pathToFileURL(resolve(String(opts.setup))).href);
      await mod.default(page);
    }
    if (opts["wait-for"]) await page.locator(String(opts["wait-for"])).first().waitFor();
    // freeze motion so two runs of an unchanged screen produce identical pixels
    await page.addStyleTag({ content: `*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}${opts.css ? String(opts.css) : ""}` });
    await page.evaluate(() => document.fonts.ready);
    const aria = await ariaText(page, opts.selector ? String(opts.selector) : "body");
    const mask = opts.mask ? String(opts.mask).split(",").map((s) => page.locator(s.trim())) : [];
    const shot = await page.screenshot({ fullPage: !!opts["full-page"], mask, animations: "disabled" });
    const { w, h } = pngSize(shot);
    const fullShot = imageTokens(w, h);
    const bAria = join(dir, "baseline", `${name}.aria.yml`), bPng = join(dir, "baseline", `${name}.png`);
    if (opts.update || !existsSync(bPng)) {
      mkdirSync(join(dir, "baseline"), { recursive: true });
      writeFileSync(bAria, aria);
      writeFileSync(bPng, shot);
      say(`BASELINE ${name}: saved ${w}x${h} screenshot + accessibility snapshot (${aria.split("\n").length} lines)`);
      say(`  open once to approve it: ${bPng}`);
      // approving a baseline means looking at it once — counted, so the ledger is not flattering
      return { verdict: "BASELINE", tier: 4, imgTok: fullShot, fullShot, images: 1 };
    }
    const diff = lineDiff(readFileSync(bAria, "utf8"), aria);
    if (diff.length) { say(`structure (accessibility) changed, ${diff.length} line(s):`); diff.forEach((l) => say(`  ${l}`)); }
    const wb = await workbench(browser);
    const px = await pixelTiers(wb, [{ label: name, base: readFileSync(bPng), cur: shot }], join(dir, "out", name), opts);
    const verdict = px.crops ? "LOOK" : diff.length ? "STRUCT" : "PASS";
    if (verdict === "PASS") say(`PASS ${name}: structure and pixels identical to baseline`);
    return { verdict, tier: px.tier, imgTok: px.imgTok, fullShot, images: 1 };
  } finally {
    await browser.close();
  }
}

async function cmdPptx(opts, dir) {
  const file = opts._[0];
  const name = opts.name;
  if (!file || !name) throw new Error("usage: pptx <file> --name <id>");
  const deck = extractDeck(readFileSync(file));
  const findings = checkDeck(deck);
  const bJson = join(dir, "baseline", `${name}.deck.json`);
  const first = opts.update || !existsSync(bJson);
  const n = deck.slides.length;
  let verdict, tier = 1, imgTok = 0, fullShot = n * imageTokens(1280, 720);
  if (first) {
    say(formatDeck(deck));
  } else {
    const d = diffDecks(JSON.parse(readFileSync(bJson, "utf8")), deck);
    say(d.length ? `structure changed vs baseline, ${d.length} item(s):` : `structure identical to baseline (${n} slides)`);
    d.forEach((l) => say(`  ${l}`));
    verdict = d.length ? "STRUCT" : "PASS";
  }
  if (findings.length) { say(`rule findings (${findings.length}):`); findings.forEach((f) => say(`  s${f.slide} ${f.rule} ${f.msg}`)); }
  if (opts.render) {
    if (!canRenderPptx()) say("render skipped: needs soffice (LibreOffice) + pdftoppm on PATH");
    else {
      const pngs = renderPptx(file);
      fullShot = pngs.reduce((a, p) => { const s = pngSize(p); return a + imageTokens(s.w, s.h); }, 0);
      const bDir = join(dir, "baseline", `${name}.slides`);
      if (first) {
        rmSync(bDir, { recursive: true, force: true });
        mkdirSync(bDir, { recursive: true });
        pngs.forEach((p, i) => writeFileSync(join(bDir, `s${i + 1}.png`), p));
        say(`baseline slide images: ${bDir}/ (open once to approve)`);
        imgTok = fullShot;
        tier = 4;
      } else {
        const pairs = pngs.map((p, i) => ({ label: `s${i + 1}`, base: existsSync(join(bDir, `s${i + 1}.png`)) ? readFileSync(join(bDir, `s${i + 1}.png`)) : null, cur: p }));
        pairs.filter((p) => !p.base).forEach((p) => say(`${p.label}: no baseline image (slide added?)`));
        const browser = await launch();
        try {
          const px = await pixelTiers(await workbench(browser), pairs.filter((p) => p.base), join(dir, "out", name), opts);
          tier = px.tier; imgTok = px.imgTok;
          if (px.crops) verdict = "LOOK";
        } finally { await browser.close(); }
      }
    }
  }
  if (first) {
    mkdirSync(join(dir, "baseline"), { recursive: true });
    writeFileSync(bJson, JSON.stringify(deck));
    verdict = "BASELINE";
  }
  if (verdict === "PASS" && findings.length) verdict = "FINDINGS";
  if (verdict === "PASS") say(`PASS ${name}`);
  return { verdict, tier, imgTok, fullShot, images: n };
}

async function main() {
  const { cmd, opts } = parseArgs(process.argv.slice(2));
  const dir = String(opts.dir ?? ".vcheck");
  const ledgerFile = join(dir, "ledger.jsonl");
  if (cmd === "report") {
    const s = summarize(readLedger(ledgerFile));
    console.log(JSON.stringify(s, null, 2));
    return 0;
  }
  if (opts.ocr && !hasOcr()) say("note: --ocr requested but tesseract is not installed; tier 3 skipped");
  const t0 = Date.now();
  let r;
  if (cmd === "ui") r = await cmdUi(opts, dir);
  else if (cmd === "pptx") r = await cmdPptx(opts, dir);
  else { console.error("usage: vcheck.mjs ui|pptx|report …  (see file header)"); return 2; }
  const text = lines.join("\n");
  const tTok = textTokens(text);
  say(`[vcheck] ${r.verdict} tier=${r.tier} tokens≈${tTok}(text,est)+${r.imgTok}(img) vs full screenshots ${r.fullShot}`);
  console.log(lines.join("\n"));
  appendLedger(ledgerFile, { target: cmd, name: String(opts.name), tier: r.tier, verdict: r.verdict, textTokens: tTok, imageTokens: r.imgTok, fullShotTokens: r.fullShot, images: r.images, ms: Date.now() - t0 });
  return ["PASS", "BASELINE"].includes(r.verdict) ? 0 : 1;
}

main().then((c) => process.exit(c), (e) => { console.error(`vcheck: ${e.message}`); process.exit(2); });
