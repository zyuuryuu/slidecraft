/**
 * font-subset-node.ts — #833: harfbuzz font subsetting for the MCP server's slide pages (get_slide_html /
 * get_deck_html / the pages get_slide_image and get_deck_image shoot).
 *
 * Why: those pages used to embed the WHOLE bundled Noto variable font (NotoSansJP ≈ 9.6MB → ≈ 12.8MB of
 * base64). get_slide_html returns the page as ONE JSON-RPC line, and the official MCP TypeScript SDK client
 * closes the stdio connection past 10MB (`ReadBuffer exceeded maximum size of 10485760`). Cutting the font
 * down to the characters the page draws keeps the page self-contained at a few hundred KB.
 *
 * How: the SAME harfbuzz calls as the HTML export (font-subset-core, R8). Only the wasm loading differs:
 * the esbuild bundle has no Vite `?init`, and the page assembly is synchronous, so the wasm file is read
 * from disk and instantiated synchronously (it has no imports), NOT inlined into cli.cjs/host.cjs
 * (≈ 0.9MB of base64 against the bundle-size cap).
 *
 * Where (#904): a shipped server (app resources / .mcpb) carries the fonts and the wasm in `fonts/` beside
 * cli.cjs/host.cjs (scripts/mcp-font-assets.mjs), so that directory is looked at first and the working
 * directory never matters there. In a dev checkout it does not exist: the repo's public/fonts and
 * node_modules are used. Anywhere they can't be found the caller embeds no font at all (never the
 * unsubsetted one), and the CSS fallback stack renders.
 */
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { subsetWithHarfbuzz, type HbExports } from "../components/font-subset-core";
import { embedFallbackFamily, type CjkClass } from "../engine/font-stack";
import { cjkClassesForTemplate } from "../engine/cjk-class";
import { resolveFontSubsetSource } from "../engine/font-subset-plan";
import { deckHasCjkText } from "../engine/deck-text-collect";
import type { EmbeddedFontFace } from "../engine/html-shell";
import type { TemplateData } from "../engine/template-loader";

const WASM_SPECIFIER = "harfbuzzjs/dist/harfbuzz-subset.wasm";

/** `fonts/` beside the running bundle (#904). null in the ESM dev build, which has no __filename. */
function shippedFontsDir(): string | null {
  return typeof __filename === "string" ? join(dirname(__filename), "fonts") : null;
}

/** undefined = not tried yet; null = tried and unavailable (cached so a missing wasm costs one lookup). */
let hb: HbExports | null | undefined;

function resolveWasmPath(): string | null {
  const shippedDir = shippedFontsDir();
  const shipped = shippedDir && join(shippedDir, basename(WASM_SPECIFIER));
  if (shipped && existsSync(shipped)) return shipped;
  const bases = [join(process.cwd(), "noop.js")];
  if (typeof __filename === "string") bases.push(__filename);
  for (const base of bases) {
    try {
      return createRequire(base).resolve(WASM_SPECIFIER);
    } catch {
      // try the next base
    }
  }
  return null;
}

function loadHarfbuzzSync(): HbExports | null {
  if (hb !== undefined) return hb;
  hb = null;
  const path = resolveWasmPath();
  if (!path) return hb;
  try {
    const instance = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(path)), {});
    hb = instance.exports as unknown as HbExports;
  } catch {
    // unreadable / invalid wasm → stay null (the caller embeds nothing)
  }
  return hb;
}

/** Subset results by font path + the page's distinct characters: re-shooting an unchanged slide (the
 *  AI's fix→check loop) skips the harfbuzz pass. Small and bounded — a page's subset is a few hundred KB. */
const cache = new Map<string, Uint8Array>();
const CACHE_MAX = 8;

/** `sourceFont` (read from `fontPath`) cut down to the glyphs of `text`, variable axes kept (one face
 *  covers every weight, as the unsubsetted embed did). null when harfbuzz is unavailable or fails —
 *  the caller then embeds nothing (do-no-harm; never the multi-MB source). */
function subsetFontForText(fontPath: string, sourceFont: () => Uint8Array, text: string, wght?: number): Uint8Array | null {
  const h = loadHarfbuzzSync();
  if (!h) return null;
  const chars = [...new Set(text)].sort().join("");
  const key = `${fontPath}\u0000${wght ?? "variable"}\u0000${chars}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key); // refresh LRU order
    cache.set(key, hit);
    return hit;
  }
  try {
    const subset = subsetWithHarfbuzz(h, sourceFont(), chars, { wght });
    cache.set(key, subset);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
    return subset;
  } catch {
    return null;
  }
}

// ── The page's @font-face faces (slide-raster's single-slide page and contact sheet) ──

/** The bundled variable-font source's path on disk (the Node sidecar has no fetch()-able asset server).
 *  SLIDECRAFT_FONT_DIR overrides; then the shipped `fonts/` beside the bundle, then the repo's
 *  `public/fonts`. null = not found. */
function fontSourcePath(cjkClass: CjkClass, env: NodeJS.ProcessEnv): string | null {
  const { assetPath } = resolveFontSubsetSource(cjkClass, false);
  const dirs = [env["SLIDECRAFT_FONT_DIR"], shippedFontsDir(), join(process.cwd(), "public", "fonts")].filter((d): d is string => !!d);
  for (const dir of dirs) {
    const p = join(dir, basename(assetPath));
    if (existsSync(p)) return p;
  }
  return null;
}

/** #833: the variable font subset to `text`, ONE face covering all weights (weightRange), same glyphs as
 *  the export's subsets. With `wght`: that one weight, static. No source / no harfbuzz / unreadable → null (the fallback stack renders). */
function loadFontFace(cjkClass: CjkClass, text: string, env: NodeJS.ProcessEnv, wght?: 400 | 700): EmbeddedFontFace | null {
  const path = fontSourcePath(cjkClass, env);
  if (!path) return null;
  try {
    const subset = subsetFontForText(path, () => readFileSync(path), text, wght);
    if (!subset) return null;
    const ttfBase64 = Buffer.from(subset).toString("base64");
    const family = embedFallbackFamily(cjkClass);
    return wght ? { family, weight: wght, ttfBase64 } : { family, weight: 400, weightRange: "100 900", ttfBase64 };
  } catch {
    return null; // unreadable source
  }
}

/** Faces for a page whose slide markup is `bodies`. The subset text is the markup itself: every character
 *  the page draws (runs, SVG labels, master texts, footers) is in it. No CJK in it → nothing to embed.
 *  `staticWeights`: Regular and Bold as separate static faces, like the HTML export's — for the PDF, where Chrome turns a
 *  variable font into Type 3 (glyph drawings) but keeps a static one as a real TrueType font. */
export function embeddedFontsFor(bodies: string[], template: TemplateData, env: NodeJS.ProcessEnv, staticWeights = false): EmbeddedFontFace[] {
  const text = bodies.join("");
  if (!deckHasCjkText(text)) return [];
  // #573: the ONE resolve→classify entry (R8) — the same class the painter's font-family asks for.
  const classes = cjkClassesForTemplate(template);
  const faces: EmbeddedFontFace[] = [];
  for (const c of classes) {
    for (const wght of staticWeights ? ([400, 700] as const) : [undefined]) {
      const f = loadFontFace(c, text, env, wght);
      if (f) faces.push(f);
    }
  }
  return faces;
}
