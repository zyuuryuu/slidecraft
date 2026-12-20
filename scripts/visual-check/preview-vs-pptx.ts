/**
 * preview-vs-pptx.ts — #830 の 3: プレビュー（共有 HTML 描画＝get_slide_image が撮るもの）と、書き出した PPTX の
 * 文字の枠を突き合わせる。AI が見て直すのはプレビュー、利用者が受け取るのは PPTX なので、両者のずれは
 * 「AI が直したつもりで PPTX が崩れている」原因になる。画像を使わずに数字で比べる。
 *
 * - プレビュー：renderSlideHtml の HTML を Playwright で開き、文字を持つ要素ごとに「位置指定された最も近い祖先」
 *   の枠（inch）と、その枠から文字がはみ出しているか（実際のブラウザ組版）を取る。
 * - PPTX：exportPptxBytes → extractDeck の文字を持つ図形。
 * - 文字列（空白を除いた先頭 16 字）で対応付け、位置・大きさの差が --tol（既定 0.1in）を超えるもの、
 *   片方にしか無い文字、プレビューでははみ出すのに PPTX の推定でははみ出さない（逆も）ものを出す。
 *
 * Usage:
 *   npx tsx scripts/visual-check/preview-vs-pptx.ts [--templates <substr,...>] [--samples <substr,...>] [--tol 0.1] [--json]
 */
import { readFileSync, readdirSync } from "node:fs";
import { resolve, join, basename } from "node:path";
import * as React from "react";
import { extractDeck } from "./lib/pptx-structure.mjs";
import { estimateFit, RULES } from "./lib/pptx-checks.mjs";
import { launch } from "./lib/browser.mjs";
import { matchBoxes, type Box, type TextBox } from "./lib/match-boxes.mjs";

// tsx compiles src/**/*.tsx with the classic JSX transform (the repo's root tsconfig has no "jsx"; Vite and
// vitest use the React plugin instead), so the components expect a global React. Provide it, then load them.
(globalThis as { React?: typeof React }).React = React;
const S = await import("../../src/mcp/session");
const { renderSlideHtml } = await import("../../src/mcp/slide-raster");

const ROOT = resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
const pick = (all: string[], f?: string) => (f ? all.filter((x) => f.split(",").some((s) => x.includes(s))) : all);
const TPL_DIR = resolve(ROOT, "public/templates/slide");
const templates = pick(readdirSync(TPL_DIR).filter((f) => f.endsWith(".pptx")).sort(), opt("templates"));
const samples = pick(readdirSync(resolve(ROOT, "samples")).filter((f) => /^(deck|manuscript)-.*\.md$/.test(f)).sort(), opt("samples"));
const tol = Number(opt("tol") ?? 0.1);
const dump = opt("dump") ? Number(opt("dump")) : null; // debug: print both box lists of slide N to stderr

/** In-page: text-bearing positioned boxes of the slide (inches), with "does the text overflow its box". */
const COLLECT = (ratio: number) => {
  const root = document.body.firstElementChild as HTMLElement;
  const r0 = root.getBoundingClientRect();
  const k = 13.333 / r0.width; // px → inch
  const seen = new Map<Element, { text: string; box: { x: number; y: number; w: number; h: number }; overflow: boolean; glyph: boolean }>();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = (n.textContent ?? "").trim();
    if (!t) continue;
    let el = n.parentElement;
    // figures are SVG: each <text> is its own box (the painter's text shape), not the figure's frame
    const svgText = el?.closest("text");
    if (svgText) el = svgText as unknown as HTMLElement;
    else while (el && el !== root && getComputedStyle(el).position !== "absolute") el = el.parentElement;
    if (!el || el === root) continue;
    const cur = seen.get(el);
    if (cur) { cur.text += `\n${t}`; continue; } // one line per text node: textKey drops list numbers at line starts
    const r = el.getBoundingClientRect();
    // same ratio as the PPTX rule (RULES.overflowRatio): a line box a few px taller than its frame is not a finding
    const overflow = !svgText && (el.scrollHeight > el.clientHeight * ratio + 2 || el.scrollWidth > el.clientWidth + 2);
    seen.set(el, { text: t, box: { x: (r.left - r0.left) * k, y: (r.top - r0.top) * k, w: r.width * k, h: r.height * k }, overflow, glyph: !!svgText });
  }
  return [...seen.values()];
};

type Row = { template: string; sample: string; slide: number; kind: string; msg: string };
const rows: Row[] = [];
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, bypassCSP: true });
const page = await ctx.newPage();
for (const t of templates) {
  const tpl = readFileSync(join(TPL_DIR, t));
  for (const m of samples) {
    const tag = { template: t.replace(/_TemplateOnly\.pptx$/, ""), sample: basename(m, ".md") };
    try {
      const s = S.createSession(null);
      await S.newProject(s, tpl, readFileSync(resolve(ROOT, "samples", m), "utf8"));
      const deck = extractDeck((await S.exportPptxBytes(s, "skip")).bytes);
      for (let i = 0; i < deck.slides.length; i++) {
        await page.setContent(renderSlideHtml(s, i), { waitUntil: "load" });
        await page.evaluate(() => document.fonts.ready);
        const preview = (await page.evaluate(COLLECT, RULES.overflowRatio)) as TextBox[];
        const pptx: TextBox[] = deck.slides[i].shapes.filter((x: { text: string; box: Box | null }) => x.text && x.box).map((x: { text: string; box: Box }) => {
          const fit = estimateFit(x); // same estimate as TEXT_OVERFLOW_EST
          return { text: x.text, box: x.box, overflow: !!fit && fit.need >= x.box.h * RULES.overflowRatio };
        });
        // layout/master fixed text ("SECTION" labels etc.) is drawn by both renderers too: pair it, never check its fit
        for (const d of deck.slides[i].decorations as { text?: string; box: Box }[]) if (d.text) pptx.push({ text: d.text, box: d.box, overflow: false });
        if (dump === i + 1) console.error(JSON.stringify({ slide: dump, preview, pptx }, null, 1));
        for (const f of matchBoxes(preview, pptx, tol)) rows.push({ ...tag, slide: i + 1, ...f });
      }
    } catch (e) {
      rows.push({ ...tag, slide: 0, kind: "ERROR", msg: String(e instanceof Error ? e.message : e).split("\n")[0] });
    }
  }
}
await browser.close();

if (args.includes("--json")) console.log(JSON.stringify(rows, null, 2));
else {
  const kinds = [...new Set(rows.map((r) => r.kind))].sort();
  const out = [`# preview vs PPTX — ${templates.length} templates × ${samples.length} samples (tolerance ${tol}in)`, "", "| kind | count | cells |", "| --- | ---: | ---: |"];
  for (const k of kinds) {
    const rs = rows.filter((r) => r.kind === k);
    out.push(`| ${k} | ${rs.length} | ${new Set(rs.map((r) => `${r.template}/${r.sample}`)).size} |`);
  }
  let cur = "";
  for (const r of rows) {
    const h = `${r.template} / ${r.sample}`;
    if (h !== cur) { out.push("", `### ${h}`); cur = h; }
    out.push(`- s${r.slide} ${r.kind} ${r.msg}`);
  }
  console.log(out.join("\n"));
}
