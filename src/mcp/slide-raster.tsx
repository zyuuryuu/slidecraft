/**
 * slide-raster.tsx — #109: render ONE slide's CURRENT drawing to PNG for `get_slide_image`
 * (the upstream AI's visual design check), and #522: the WHOLE deck as one labeled contact sheet
 * for `get_deck_image` (the finishing check in one round trip — same page markup, same rasterizer,
 * shot once at a planned window size). 方式 A1, decided in #109 and not deviated from:
 *
 *  - The page IS the shared rendering: the SAME SlideCard the preview mounts and the HTML export
 *    SSRs (WYSIWYG single source — #105's drawing fixes apply here automatically), wrapped by
 *    html-shell's assembleSlidePage (zero <script>, CSP forbids script + all network).
 *  - Fonts: the bundled Noto variable fonts (the exact sources the HTML export subsets from,
 *    #115/#193/#194) are embedded SUBSET to the characters the page's markup contains (#833 —
 *    unsubsetted, a Japanese page was ≈ 12.8MB and get_slide_html's reply broke the MCP SDK client's
 *    10MB stdio buffer). Variable axes are kept, so one face still covers every weight and glyph
 *    shapes stay identical to the export's subsets. Best-effort (do-no-harm): a missing font asset or
 *    harfbuzz wasm skips embedding and the CSS fallback stack takes over.
 *  - Browser: ONLY what the machine already has (env override → system Chrome/Edge). No auto
 *    download, no bundling — an app-pinned browser rots into a known-vulnerable one; browser
 *    security lifetime belongs to the OS/vendor auto-update (#109's security decision;
 *    ADR-0017's pinned-DL pattern explicitly does NOT extend to browsers). Absent → GuardError
 *    with guidance (never-silent) — screenshots are optional, the rest of the server still works.
 *  - Confinement: disposable profile, extensions/sync/first-run off, and the network is DEAD
 *    (all HTTP(S) forced through a closed local proxy port + DNS mapped to NOTFOUND — the proxy
 *    kills direct-IP fetches DNS rules can't). Chromium's sandbox stays ON by default;
 *    SLIDECRAFT_BROWSER_NO_SANDBOX=1 is an explicit opt-out for root-only containers.
 *
 * MCP layer (fs/child_process allowed; R2 engine purity untouched). Doc state comes from the
 * host's existing resolution — this module takes a Session and holds nothing (ADR-0033 D1).
 */
import { findSlideLayout } from "../engine/body-arrange-layout";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../components/SlidePreview";
import { slideSizeOf, type SlideSize } from "../components/slide-size";
import { buildCatalog } from "../engine/template-catalog";
import { autoSelectLayout } from "../engine/template-loader";
import { materializeDerivedSlides, sectionFooterFor } from "../engine/deck-sections";
import { slideNumberFor } from "../engine/slide-number";
import { assembleSlidePage, assembleContactSheetPage } from "../engine/html-shell";
import { type Session, requireLoaded, assertIndex } from "./session";
import { GuardError } from "./guard-errors";
import { shootHtml } from "./shot-browser";
import { IMAGE_LIMIT, fitsImageLimit } from "./ai-image-budget";
import { embeddedFontsFor } from "./font-subset-node";

/** px-per-inch, same reference scale as the HTML export (deck-html-export). */
export const SCALE = 96;
/** The slide page as get_slide_html returns it: 13.33×7.5in at 96dpi, rounded up to whole pixels. */
const STAGE_PX_W = 1280;
const STAGE_PX_H = 720;
/** get_slide_image's picture (#850): 700 image tokens instead of 1,196 at 1280×720; body text stays readable. */
export const RASTER_W = 960;
export const RASTER_H = 540;

/** The slide's own page in px at SCALE (a template that is not 16:9 keeps its shape, #1087). */
export function stageOf(template: { slideSize?: SlideSize }): { stageW: number; stageH: number } {
  const { w, h } = slideSizeOf(template);
  return { stageW: w * SCALE, stageH: h * SCALE };
}

/** get_slide_image's size for a slide of this shape: as many pixels (so as many image tokens) as the 16:9 picture. */
export function rasterSize(size?: SlideSize): { width: number; height: number } {
  if (!size) return { width: RASTER_W, height: RASTER_H };
  const k = Math.sqrt((RASTER_W * RASTER_H) / (size.w * size.h));
  return { width: Math.floor(size.w * k), height: Math.floor(size.h * k) };
}

// ── Browser discovery: env override → system Chrome/Edge → null ──

const LINUX_CANDIDATES = [
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/microsoft-edge",
  "/snap/bin/chromium",
];
const DARWIN_CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
];
function winCandidates(env: NodeJS.ProcessEnv): string[] {
  const roots = [env["PROGRAMFILES"], env["ProgramFiles(x86)"], env["LOCALAPPDATA"]].filter((r): r is string => !!r);
  return roots.flatMap((r) => [join(r, "Google/Chrome/Application/chrome.exe"), join(r, "Microsoft/Edge/Application/msedge.exe")]);
}

/** システムにある Chromium 系ブラウザの探索。SLIDECRAFT_BROWSER（明示指定）が最優先 — 指定が
 *  実在しないときは fallthrough せず never-silent に落とす（黙って別のブラウザで撮らない）。
 *  SLIDECRAFT_BROWSER_CANDIDATES はテスト用シーム（`:` 区切りで候補列を差し替え）。 */
export function findBrowser(env: NodeJS.ProcessEnv = process.env): { path: string; source: "env" | "system" } | null {
  const explicit = env["SLIDECRAFT_BROWSER"];
  if (explicit) {
    if (!existsSync(explicit)) {
      throw new GuardError(`SLIDECRAFT_BROWSER に指定されたブラウザが見つかりません: ${explicit}`, "browser-not-found");
    }
    return { path: explicit, source: "env" };
  }
  const candidates = env["SLIDECRAFT_BROWSER_CANDIDATES"]
    ? env["SLIDECRAFT_BROWSER_CANDIDATES"].split(":")
    : process.platform === "darwin"
      ? DARWIN_CANDIDATES
      : process.platform === "win32"
        ? winCandidates(env)
        : LINUX_CANDIDATES;
  for (const c of candidates) if (c && existsSync(c)) return { path: c, source: "system" };
  return null;
}

// ── Single-slide page (shared rendering) ──

/** The deck as the renderer sees it: derived slides materialized, catalog built — resolved ONCE per
 *  call so a whole-deck sheet doesn't redo it per slide. */
export function preparedDeck(session: Session) {
  const { deck, template } = requireLoaded(session);
  const catalog = buildCatalog(template);
  return { prepared: materializeDerivedSlides(deck, catalog), template, catalog };
}

/** SSR ONE slide's markup (SlideCard, exportMode, 96dpi) — THE single render path (R8): the
 *  single-slide page and the deck contact sheet both wrap exactly this string. */
export type PreparedDeck = ReturnType<typeof preparedDeck>;
export function renderSlideBody(p: PreparedDeck, index: number, numbered = true): string {
  const { prepared, template, catalog } = p;
  const slide = prepared.slides[index];
  const layoutName = autoSelectLayout(slide, index, prepared.slides.length, catalog);
  const layout = findSlideLayout(template, slide, layoutName);
  return renderToStaticMarkup(
    <SlideCard
      slide={slide}
      slideIndex={index}
      totalSlides={prepared.slides.length}
      layout={layout}
      masterBgColor={template.masterBgColor}
      masterBackgroundImage={template.masterBackgroundImage}
      masterBackgroundGradient={template.masterBackgroundGradient}
      masterDecorations={template.masterDecorations}
      masterImages={template.masterImages}
      masterStaticTexts={template.masterStaticTexts}
      themeColors={template.themeColors}
      themeFonts={template.themeFonts}
      scale={SCALE}
      sectionFooterText={sectionFooterFor(prepared, index)}
      slideSize={template.slideSize}
      slideNumber={numbered ? slideNumberFor(template, catalog, layoutName, index) : null}
      exportMode
    />,
  );
}

/** What get_deck_image `onlyChanged` remembers of a slide the AI was shown: its drawing without the page number, so
 *  that slides which only moved are not sent again (#1088). */
export const shownKey = (p: PreparedDeck, index: number): string => renderSlideBody(p, index, false);

/** SSR ONE slide to a self-contained, script-free page — the SAME SlideCard + layout resolution +
 *  derived-slide materialization as the preview and the HTML export (WYSIWYG single source). */
export function renderSlideHtml(session: Session, index: number, env: NodeJS.ProcessEnv = process.env): string {
  return renderSlidePage(session, index, env).html;
}

/** renderSlideHtml plus the slide's shownKey (what the only-changed bookkeeping hashes).
 *  `shownW` = draw the finished slide at this width (get_slide_image). */
function renderSlidePage(session: Session, index: number, env: NodeJS.ProcessEnv, shownW?: number): { html: string; body: string } {
  const p = preparedDeck(session);
  assertIndex(p.prepared, index);
  const body = renderSlideBody(p, index);
  return {
    html: assembleSlidePage(body, { ...stageOf(p.template), shownW, embeddedFonts: embeddedFontsFor([body], p.template, env) }),
    body: shownKey(p, index),
  };
}

// ── Deck contact sheet (#522): every slide as a labeled thumbnail on ONE page, shot ONCE ──

/** Sizing. The sheet stays inside IMAGE_LIMIT (ai-image-budget.ts), so every model sees the pixels we shot:
 *  - columns 5 / maxSlides 30: one default call covers a typical deck; its cells are ≈240 px (≈300 px up to 20
 *    slides) — layout, overflow and overlap are visible, text is not meant to be read here (that is get_slide_image's job);
 *  - minCellW: below this a thumbnail shows nothing, so a tall request (few columns × many slides) puts fewer slides
 *    on the sheet (truncated + nextStart) instead of shrinking them further. */
export const DECK_SHEET = { columns: 5, maxSlides: 30, minCellW: 200, labelH: 20, gap: 8, pad: 8 } as const;

export interface DeckSheetOptions {
  /** First slide (0-based, default 0). Out of range → index-out-of-range. */
  start?: number;
  /** Grid columns (default DECK_SHEET.columns; clamped to the slide count so a short deck gets bigger cells). */
  columns?: number;
  /** Max slides on this sheet (default DECK_SHEET.maxSlides). Slides left after the window → truncated:true. */
  maxSlides?: number;
}

export interface DeckSheetPlan {
  from: number;
  count: number;
  total: number;
  truncated: boolean;
  columns: number;
  rows: number;
  cellW: number;
  cellH: number;
  width: number;
  height: number;
}

/** Pure geometry: window the deck (start/maxSlides), then lay it out with fitSheet. The browser window is set to
 *  exactly width×height. */
export function planDeckSheet(total: number, o: DeckSheetOptions, size?: SlideSize): DeckSheetPlan {
  const from = o.start ?? 0;
  if (!Number.isInteger(from) || from < 0 || from >= total) {
    throw new GuardError(`スライド番号が範囲外です（0..${total - 1}）: ${from}`, "index-out-of-range");
  }
  const { columns, maxSlides } = sheetRequest(o);
  const sheet = fitSheet(Math.min(maxSlides, total - from), columns, RASTER_W, size);
  // truncated = slides remain AFTER this window (the caller pages on with start = from + count).
  return { from, total, truncated: from + sheet.count < total, ...sheet };
}

/** The caller's grid request with defaults, validated (shared by the full and the only-changed sheet). */
export function sheetRequest(o: Pick<DeckSheetOptions, "columns" | "maxSlides">): { columns: number; maxSlides: number } {
  const { columns = DECK_SHEET.columns, maxSlides = DECK_SHEET.maxSlides } = o;
  if (!Number.isInteger(maxSlides) || maxSlides < 1) throw new GuardError(`maxSlides は 1 以上の整数で指定してください: ${maxSlides}`, "invalid-argument");
  if (!Number.isInteger(columns) || columns < 1) throw new GuardError(`columns は 1 以上の整数で指定してください: ${columns}`, "invalid-argument");
  return { columns, maxSlides };
}

/** Pure grid geometry shared by the full sheet and the only-changed sheet (R8: ONE sizing meaning): the largest
 *  whole-pixel cells, up to `maxCellW`, that keep the sheet inside IMAGE_LIMIT. When even minCellW cells do not fit,
 *  slides are left out (`count` < asked) — the caller reports them. */
export function fitSheet(asked: number, wantCols: number, maxCellW: number = RASTER_W, size?: SlideSize): Pick<DeckSheetPlan, "count" | "columns" | "rows" | "cellW" | "cellH" | "width" | "height"> {
  const { labelH, gap, pad, minCellW } = DECK_SHEET;
  const { w, h } = slideSizeOf({ slideSize: size });
  for (let count = asked; ; count--) {
    // More columns than fit side by side at minCellW would never fit, whatever the count.
    const columns = Math.min(wantCols, count, Math.floor((IMAGE_LIMIT.edge - 2 * pad + gap) / (minCellW + gap)));
    const rows = Math.ceil(count / columns);
    for (let cellW = maxCellW; cellW >= Math.min(minCellW, maxCellW); cellW--) {
      const cellH = Math.round((cellW * h) / w);
      const width = 2 * pad + columns * cellW + (columns - 1) * gap;
      const height = 2 * pad + rows * (labelH + cellH) + (rows - 1) * gap;
      if (fitsImageLimit(width, height)) return { count, columns, rows, cellW, cellH, width, height };
    }
  }
}

/** ONE self-contained page with slides [from, from+count) as labeled thumbnails — each cell wraps the
 *  byte-identical markup renderSlideHtml puts in its <body> (R8: no second render path). */
export function renderDeckHtml(session: Session, o: DeckSheetOptions, env: NodeJS.ProcessEnv = process.env): { html: string; meta: DeckSheetPlan; bodies: string[] } {
  const p = preparedDeck(session);
  const meta = planDeckSheet(p.prepared.slides.length, o, p.template.slideSize);
  const indices = Array.from({ length: meta.count }, (_, k) => meta.from + k);
  return { ...renderCellsPage(p, indices.map((i) => ({ index: i, slideHtml: renderSlideBody(p, i) })), meta, env), meta };
}

/** The contact-sheet page for ANY list of pre-rendered cells (full window or only-changed subset). */
export function renderCellsPage(
  p: PreparedDeck,
  cells: Array<{ index: number; slideHtml: string }>,
  g: Pick<DeckSheetPlan, "columns" | "cellW" | "cellH" | "width" | "height">,
  env: NodeJS.ProcessEnv,
): { html: string; bodies: string[] } {
  const html = assembleContactSheetPage(cells, {
    ...stageOf(p.template),
    columns: g.columns,
    cellW: g.cellW,
    cellH: g.cellH,
    labelH: DECK_SHEET.labelH,
    gap: DECK_SHEET.gap,
    pad: DECK_SHEET.pad,
    width: g.width,
    height: g.height,
    embeddedFonts: embeddedFontsFor(cells.map((c) => c.slideHtml), p.template, env),
  });
  return { html, bodies: cells.map((c) => shownKey(p, c.index)) };
}

// ── Headless rasterization (confined) ──

/** Screenshot `html` in the given Chromium-family browser. Network is DEAD (closed-port proxy +
 *  NOTFOUND DNS), profile is disposable, sandbox stays on unless explicitly opted out (root
 *  containers); the browser stays open briefly for the next picture (shot-browser, #852). Returns the PNG
 *  bytes; any failure is a modeled, never-silent GuardError.
 *  `width`/`height` size the window (default: the full-size slide page). */
export function rasterizeHtml(
  browserPath: string,
  html: string,
  opts: { timeoutMs?: number; env?: NodeJS.ProcessEnv; width?: number; height?: number } = {},
): Promise<Buffer> {
  return shootHtml(browserPath, html, {
    timeoutMs: opts.timeoutMs ?? 30_000,
    env: opts.env ?? process.env,
    width: opts.width ?? STAGE_PX_W,
    height: opts.height ?? STAGE_PX_H,
  });
}

export interface SlideImage {
  pngBase64: string;
  mimeType: "image/png";
  width: number;
  height: number;
  browserPath: string;
}

/** Browser absence is a modeled, GUIDING error (screenshots are optional; the server keeps working
 *  without them) — ONE wording for get_slide_image, get_deck_image and export_pdf. */
export function requireBrowser(env: NodeJS.ProcessEnv): string {
  const found = findBrowser(env);
  if (!found) {
    throw new GuardError(
      "画像と PDF を作るための Chromium 系ブラウザが見つかりません。Google Chrome / Microsoft Edge をインストールするか、環境変数 SLIDECRAFT_BROWSER に実行ファイルのパスを指定してください（このツールは任意機能です — 他のツールはブラウザなしで動作します）。",
      "browser-not-found",
    );
  }
  return found.path;
}

/** The full get_slide_image path: resolve doc state → shared-rendering page → confined headless
 *  screenshot. */
export async function rasterizeSlide(session: Session, index: number, env: NodeJS.ProcessEnv = process.env): Promise<SlideImage & { shownBodies: string[] }> {
  const browserPath = requireBrowser(env);
  const { width, height } = rasterSize(requireLoaded(session).template.slideSize);
  const { html, body } = renderSlidePage(session, index, env, width);
  const png = await rasterizeHtml(browserPath, html, { env, width, height });
  return { pngBase64: png.toString("base64"), mimeType: "image/png", width, height, browserPath, shownBodies: [body] };
}

export type DeckImage = SlideImage & DeckSheetPlan & { shownBodies: string[] };

/** The full get_deck_image path (#522): the contact-sheet page, shot ONCE at exactly the planned
 *  width×height by the same confined rasterizer as get_slide_image. */
export async function rasterizeDeck(session: Session, o: DeckSheetOptions, env: NodeJS.ProcessEnv = process.env): Promise<DeckImage> {
  const browserPath = requireBrowser(env);
  const { html, meta, bodies } = renderDeckHtml(session, o, env);
  // Same 30 s deadline as one slide (measured <1 s for 30 slides) — a longer one would outlive the
  // MCP SDK's default 60 s client timeout and turn a modeled raster-timeout into a transport error.
  const png = await rasterizeHtml(browserPath, html, { env, width: meta.width, height: meta.height });
  return { pngBase64: png.toString("base64"), mimeType: "image/png", browserPath, ...meta, shownBodies: bodies };
}
