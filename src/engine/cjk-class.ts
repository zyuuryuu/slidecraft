/**
 * cjk-class.ts — THE single entry for "which CJK font class (gothic / mincho) does this text style
 * need" (pure, R2). #573 / R8: the preview painter (SlidePreview's font-family chain), the HTML
 * export's embedded @font-face subsets (deck-html-export) and the MCP raster's embedded faces
 * (slide-raster) all call this, so the class the CSS asks for is always the class that is embedded.
 *
 * A master style's `fontName` is a raw theme token (`+mj-lt` / `+mn-lt`) by the template-loader
 * contract (#532), so it MUST be resolved against the theme fontScheme (master-remake's
 * resolveFontToken — the one resolver) before classification: classifying the token string itself
 * always yields "gothic", which silently dropped the Serif subset for Mincho templates.
 *
 * Lives in its own module (not font-stack.ts) so the leaf font-stack stays free of the heavier
 * master-remake import graph; import direction is components/mcp → engine/cjk-class → font-stack,
 * master-remake.
 */
import { cjkFontFamily, classifyCjkFont, DEFAULT_EA_FONT, type CjkClass } from "./font-stack";
import { boldFace, signFace } from "./real-bold";
import { escXml } from "./md-to-ooxml";
import { resolveFontToken } from "./master-remake";
import type { TemplateData, ThemeFonts } from "./template-loader";

/** CJK class of one text style: the East-Asian typeface when declared (the loader never stores a
 *  token there), else the theme-resolved Latin typeface. */
export function cjkClassForStyle(style: { fontName: string; eaFontName?: string }, themeFonts: ThemeFonts | undefined): CjkClass {
  return classifyCjkFont(style.eaFontName ?? resolveFontToken(style.fontName, themeFonts));
}

/** The CSS font-family of a table's cells (#969): the theme's body fonts, which PowerPoint gives a table that
 *  names no typeface (table-ooxml writes none). `box` is the fallback when no theme is loaded. */
export function tableFontFamily(box: { fontName: string; eaFontName?: string }, themeFonts: ThemeFonts | undefined): string {
  if (themeFonts) return pageFontFamily(themeFonts);
  return styleFontFamily(box, themeFonts);
}

/** The CSS font-family of a slide's text that names no typeface (#976): the theme's body fonts, as PowerPoint gives a
 *  text box without one. SlideCard sets it on the slide itself, so every layer inherits it. */
export function pageFontFamily(themeFonts: ThemeFonts | undefined): string {
  return styleFontFamily(bodyFonts(themeFonts), themeFonts);
}

function bodyFonts(themeFonts: ThemeFonts | undefined): { fontName: string; eaFontName?: string } {
  return { fontName: themeFonts ? "+mn-lt" : DEFAULT_EA_FONT, eaFontName: themeFonts?.minorEa };
}

/** The CSS font-family of a template's fixed text (#987): the typefaces its shape names, else undefined = inherit the
 *  slide's. The fallbacks after them are the body text's class, the one the exports always embed. */
export function staticFontFamily(own: { latin?: string; ea?: string } | undefined, themeFonts: ThemeFonts | undefined): string | undefined {
  if (!own?.latin && !own?.ea) return undefined;
  const body = bodyFonts(themeFonts);
  const ea = own.ea ? resolveFontToken(own.ea, themeFonts) : body.eaFontName;
  return cjkFontFamily(resolveFontToken(own.latin ?? body.fontName, themeFonts), ea, cjkClassForStyle(body, themeFonts));
}

function styleFontFamily(style: { fontName: string; eaFontName?: string }, themeFonts: ThemeFonts | undefined): string {
  return cjkFontFamily(resolveFontToken(style.fontName, themeFonts), style.eaFontName, cjkClassForStyle(style, themeFonts));
}

/** The typefaces of a box's runs that its own typeface does not do (real-bold): bold runs, and the minus sign of a number
 *  (only in boxes SlideCraft wrote). XML for the PPTX, CSS for the preview; a missing one = the box's own, inherited. */
export function runFonts(ph: { style: { fontName: string; eaFontName?: string }; flush?: boolean }, themeFonts: ThemeFonts | undefined): { bold?: RunFace; sign?: RunFace } {
  const sign = ph.flush ? signFace(resolveFontToken(ph.style.fontName, themeFonts)) : undefined;
  return { bold: boldRunFonts(ph.style, themeFonts), ...(sign ? { sign: { xml: `<a:latin typeface="${sign}"/><a:ea typeface="${sign}"/>`, css: sign } } : {}) };
}

interface RunFace { xml: string; css: string }

function boldRunFonts(style: { fontName: string; eaFontName?: string }, themeFonts: ThemeFonts | undefined): RunFace | undefined {
  const latin = resolveFontToken(style.fontName, themeFonts);
  const ea = style.eaFontName ?? latin;
  const bold = { fontName: boldFace(latin), eaFontName: boldFace(ea) };
  if (bold.fontName === latin && bold.eaFontName === ea) return undefined;
  return { xml: `<a:latin typeface="${escXml(bold.fontName)}"/><a:ea typeface="${escXml(bold.eaFontName)}"/>`, css: styleFontFamily(bold, themeFonts) };
}

type MasterFonts = Pick<TemplateData, "masterTitleStyle" | "masterBodyStyle" | "themeFonts">;

/** The CJK classes a template's master title + body text need (what an export must embed). */
export function cjkClassesForTemplate(tpl: MasterFonts & { layouts?: readonly { master?: MasterFonts }[] }): Set<CjkClass> {
  const masters = new Set([tpl, ...(tpl.layouts ?? []).flatMap((l) => l.master ?? [])]); // #99: every master a page may use
  return new Set([...masters].flatMap((m) => [cjkClassForStyle(m.masterTitleStyle, m.themeFonts), cjkClassForStyle(m.masterBodyStyle, m.themeFonts)]));
}
