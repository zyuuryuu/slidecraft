/**
 * scripts/spike-824/render.tsx — #824 spike demo: render the sample deck (sample.md) with a shipped template
 * to (1) the preview PNG (the MCP raster = SlideCard SSR, same as the app) and (2) a PPTX, plus the
 * layout block's diagnostics. Usage: npx tsx scripts/spike-824/render.tsx <outDir> [templateFile]
 * Rasterizing needs a Chrome (SLIDECRAFT_BROWSER or a system one). The PPTX is rendered separately with
 * LibreOffice for the side-by-side check (see the PR body).
 */
import React from "react";
(globalThis as { React?: typeof React }).React = React; // tsx compiles JSX with the classic runtime here
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const HERE = dirname(fileURLToPath(import.meta.url));
import { createSession } from "../../src/mcp/session";
import { rasterizeSlide } from "../../src/mcp/slide-raster";
import { parseMd } from "../../src/engine/md-parser";
import { loadTemplate, autoSelectLayout, findLayout } from "../../src/engine/template-loader";
import { buildCatalog } from "../../src/engine/template-catalog";
import { generatePptx } from "../../src/engine/placeholder-filler";
import { slideFigures } from "../../src/engine/slide-figures";
import { planLayoutBlock } from "../../src/engine/layout-block-paint";
import { isLayoutBlock } from "../../src/engine/layout-block-parse";
import { bodyPlaceholders, nthBody } from "../../src/engine/visual-placement";

const out = resolve(process.argv[2] ?? "/tmp/spike-824");
const tplFile = process.argv[3] ?? "技術報告_スタンダード水色_TemplateOnly.pptx";
mkdirSync(out, { recursive: true });
const md = readFileSync(resolve(HERE, "sample.md"), "utf8");

async function main() {
  const template = await loadTemplate(readFileSync(resolve(HERE, "../../public/templates/slide", tplFile)));
  const catalog = buildCatalog(template);
  const deck = parseMd(md, catalog);
  const s = createSession();
  s.deck = deck; s.template = template; s.catalog = catalog; s.meta = { templateName: tplFile };
  const tag = tplFile.split("_")[0];
  for (let i = 0; i < deck.slides.length; i++) {
    const img = await rasterizeSlide(s, i);
    writeFileSync(resolve(out, `${tag}-preview-${i + 1}.png`), Buffer.from(img.pngBase64, "base64"));
    const layout = findLayout(template, autoSelectLayout(deck.slides[i], i, deck.slides.length, catalog))!;
    for (const f of slideFigures(deck.slides[i])) {
      if (f.kind !== "code" || !isLayoutBlock(f)) continue;
      const ph = nthBody(bodyPlaceholders(layout.placeholders), f.placeholderIdx)!;
      const plan = planLayoutBlock(f.content, ph.style, { basePt: ph.style.fontSize, themeColors: template.themeColors, pageBg: layout.background ?? template.masterBgColor });
      console.log(`slide ${i + 1} [${layout.name}] box=${JSON.stringify(ph.style && { x: ph.style.x, y: ph.style.y, w: ph.style.w, h: ph.style.h })} issues=${JSON.stringify(plan.issues)}`);
    }
  }
  writeFileSync(resolve(out, `${tag}.pptx`), await generatePptx(deck, template));
  console.log(`wrote ${out}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
