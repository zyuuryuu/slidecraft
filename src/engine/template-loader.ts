/**
 * template-loader.ts — Load a PPTX template and extract layout registry.
 *
 * Reads a template PPTX (with no slides, only slideLayouts + slideMaster)
 * via JSZip and builds a LayoutInfo[] registry for use by the placeholder filler.
 */

import JSZip from "jszip";
import { loadZipSafe, readCappedString, readEntryString, ZIP_LIMITS } from "./zip-safe";
import type { SlideIR } from "./slide-schema";
import { LAYOUT_NAMES } from "./slide-schema";
import type { TakeawayBand } from "./takeaway-band";
import type { SubtitleBand } from "./subtitle-band";
import { pickLayout, bestBodyBearing, bodiesReadInOrder, quoteTextHasBox, usesMetaIdxConvention, recoverLayoutTitle, recoverLayoutSubtitle, isContentBody, placeholderRole, BUILTIN_ROLE_DESCR_PREFIX, type LayoutCatalog, type PlaceholderRole } from "./template-catalog";
import { headerLabelOf } from "./header-label";
import { inferFunction, type ElementFunction } from "./master-scorer";
import { preferFieldVariant } from "./field-variant";
import { oneBodyForStack } from "./body-auto-stack";
import { oneBodyForFigures } from "./body-figures";
import { hasQuoteText, slideMarker, type SlideMarkerKind } from "./slide-markers";
import { parseColorRef, resolveColor } from "./ooxml-resolve";
import { nestedLevelFontSize } from "./nested-level-font";
import { textInsets, type TextInsets } from "./text-insets";
import { stampKickerPlaces, type KickerPlace } from "./kicker-place";
import type { TableFit } from "./table-layout";
import { masterParentType, statedText, type StatedText, type TextAnchor } from "./placeholder-inherit";
import { staticTextFlow, textAngle, type StaticTextFlow } from "./static-text";
import { presetAdj, roundRectRadius } from "./ooxml-round-rect";
import { repairOwnLayout } from "./lststyle-level1";
import { markPanels } from "./template-panels";
import { stepBadgeOf, type StepBadge } from "./step-badge";
import { withoutLineSpacing, parseLevelSpacing, type LevelSpacing } from "./list-indent";
import { level1TextColor, markGlyph, parseLevelMarks, withoutMarkColor, type LevelMark } from "./list-marker-style";
import { buildRelMap, resolveBlipFillSrc, gradFillCss, fillAlpha, pictureCrop, pictureTile, backgroundImageSrc, backgroundGradientCss } from "./ooxml-fill";
import { readStyleDensity, type StyleDensity } from "./style-meta";
import { type Xf, IDENTITY_XF, transformRect, propBlock, withoutHidden, parseSpin, placeShape, type Spin } from "./ooxml-geom";
import { lineBounds, lineWidth, slantedLine, type DecoLine } from "./deco-line";
import { themeShapeStyles, withThemeStyle, type ShapeStyles } from "./shape-style";
import { drawnShapes, type DrawnShape } from "./shape-walk";
import { cornerRadii, customPath, presetPath } from "./shape-path";
import { outerShadow, type DecoShadow } from "./ooxml-shadow";
import { layoutPinHonored } from "./layout-pin";
import { readLayoutName } from "./layout-name";
import { slideRoleRegions, CANONICAL_FALLBACK, pickRoleLayout, tableForPick, roleCountMismatch } from "./slide-role-regions";
import { withFootNotes } from "./foot-notes";
import { oneBodyForPlacement } from "./body-place";
import { columnOrdinals, drawsGroups, slideArrange } from "./figure-placement";
import { slideFigures } from "./slide-figures";
import { pickOnHomeMaster } from "./master-consistency";
import { listMasters, masterNoOf, masterPath, masterRelsPath, nameApart, type MasterPart } from "./slide-masters";

// ── Types ──

export interface PlaceholderStyle {
  x: number; // inches
  y: number;
  w: number;
  h: number;
  fontSize: number; // points
  fontColor: string; // hex without #
  fontName: string;
  eaFontName?: string; // <a:ea> East-Asian typeface (#192/#115-a) — the visible font for JP text
  bold: boolean;
  align: string; // "l", "ctr", "r"
  bulletChar: string; // bullet glyph from the master/layout; "" = no bullet
  // Per-level (1-3) font size in points for nested bullets (#103, preview only): the shape's own
  // lstStyle wins, else the master bodyStyle's, else undefined (the SSR preview computes a
  // step-down fallback — "master の lvl2-4 スタイル継承に任せ、無ければ段階縮小").
  levelFontSizes?: (number | undefined)[];
  levelSpacing?: LevelSpacing[]; // #954: lvl1-4 の字下げと段落間隔（list-indent.ts）
  levelMarks?: LevelMark[]; // lvl1-4 の行頭記号と文字の色・太さ（list-marker-style.ts・プレビュー専用）
  tableFit?: TableFit; // #1325: the table in this box keeps this size, chosen while the box was taller (text-below)
  insets?: TextInsets; // #966: 枠の縁と文字の間（text-insets.ts）。無ければ OOXML の既定値
}

export interface PlaceholderInfo {
  idx: string;
  type: string; // "body", "ctrTitle", "subTitle", "sldNum", etc.
  name: string; // shape name from cNvPr
  shapeXml: string; // full normalized shape XML for cloning into slides
  style: PlaceholderStyle; // extracted position + style for preview
  // ADR-0025: a role resolved at load by the gated title recovery (recoverLayoutTitle). When set,
  // placeholderRole returns it verbatim — so a body-typed/mis-authored "Title" placeholder binds the
  // deck title. Only ever set to "title", and only when the layout had no title role (gate).
  resolvedRole?: PlaceholderRole;
  // Whether THIS template uses Alledito's idx-meta convention (idx 10/11/12→category/date/footer,
  // 15/16→title/subtitle). Stamped per-template at load (usesMetaIdxConvention). A bare third-party
  // master (no dotted names, no typed sldNum/dt/ftr meta — e.g. CX Sample) sets it false so its
  // body-typed idx-10..16 placeholders read as REAL content, not meta. Undefined ⇒ true (canonical).
  metaIdxConvention?: boolean;
  ownStyle?: boolean; // set per slide (body-split.extraBody): a box the layout does not have, so it carries its text style itself
  figureOf?: string; // #1140: the ordinal of the visual this box takes on THIS slide (column-figures; never on a loaded template)
  belowOf?: { idx: string; tail: number }; // #1325: this box draws the last `tail` paragraphs of box `idx`, written below a figure (text-below)
  flush?: boolean; // lIns="0" on a template Alledito wrote: one whose columns body-figure-split may re-divide
  slideSized?: true; // style.fontSize was chosen for this slide (panel-settle, panel-heads): the export writes the size on the runs
  anchor?: TextAnchor; // #1014 / #1091: middle or bottom, stated here or on the master (the preview draws it); absent = top
  badge?: StepBadge; // #975: a step's numbered arrow, drawn as the box itself (templates Alledito wrote only)
  // F0b (master-intake.md §2 部品0): the ACTUAL slide size (inches), stamped ONLY when the template is
  // NOT canonical 16:9 13.333×7.5. geometryRole's role thresholds are ratios of the slide dims, so an
  // A4/4:3/smaller-16:9 master needs the real size to classify geometry correctly. Undefined ⇒ canonical
  // (geometryRole uses its 13.333×7.5 defaults) ⇒ 16:9 templates are byte-identical.
  slideSize?: { w: number; h: number };
  // F1 (§2 部品1/2): the relative-attribute scorer's verdict, stamped at load (inferFunction). Used by
  // the do-no-harm binding gate: a placeholder inferred "chrome" (thin edge strip) never receives
  // body/title content even if its (mislabeled) role is body — the header-bug fix. Healthy chrome is
  // already a meta role, so the gate is a no-op on healthy masters (byte-identical).
  inferredFunction?: ElementFunction;
  headerLabel?: boolean; // #1106: a one-line label above the content (header-label.ts), not a body region
  // #293: a BUILT-IN layout's explicitly declared role (template-layout-library.ts's LayoutPhDef.role),
  // recovered from the `<p:cNvPr descr>` marker template-writer.ts stamps (BUILTIN_ROLE_DESCR_PREFIX).
  // placeholderRole() (template-catalog.ts) honors it over the idx-META convention, since that
  // convention was designed for third-party masters (ADR-0023) and otherwise misreads shared idx
  // 10/11/12 slots whose meaning differs per built-in layout. Undefined on any third-party master
  // (never stamped there) ⇒ byte-identical fallback to type/idx.
  builtinRole?: PlaceholderRole;
}

export interface DecoRect extends DecoShape {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string; // fill hex without #
  border?: string; // outline color hex without #, RRGGBBAA when see-through (a bordered/white card would otherwise vanish)
  borderWidth?: number; // #1153: inches; absent = 1pt
  hollow?: boolean; // #1153: outline only — what lies behind shows (`color` means nothing)
  alpha?: number; // #1153: how opaque the fill is, 0–1 (a gradient: its stops' mean; the CSS carries each). Absent = 1
  gradient?: string; // CSS linear-gradient for a <a:gradFill> shape (rect divs use it; a bordered polygon falls back to `color`)
  // #241: this shape sits under a NET-flipped transform (an odd number of flipH/flipV ancestor
  // groups). The rect (x/y/w/h above) is already mirrored by transformRect, but an ASYMMETRIC shape
  // drawn from its own local geometry — a custGeom `path` or a DECO_POLYGONS preset — also needs its
  // drawing mirrored, or it renders right-side-up in a mirrored box. Derived straight from the
  // composed Xf's sign (xf.sx/sy < 0), not tracked as a separate flag, so it can't drift out of sync
  // with the position (R8).
  // #1119: the shape's own flipH/flipV counts too.
  flipH?: boolean;
  flipV?: boolean;
  rot?: number; // #1119: degrees clockwise about the centre of x/y/w/h (the box before turning). Absent = upright
  apex?: number; // #1135: a triangle's top corner, 0 (left) – 1 (right). Absent = the middle
  panelXml?: string; // a panel panel-fit may lengthen on a slide (templates Alledito wrote): its shape, to be copied
  line?: DecoLine; // #1119: a slanted line; x/y/w/h = the box around it, `color` = its colour
}

/** What a DecoRect and an ImageDeco share (#1163). */
interface DecoShape {
  radius?: number; // corner radius in inches (roundRect / ellipse) — for a faithful preview
  corners?: [number, number, number, number]; // radii (inches) from the top left clockwise, when they differ
  prst?: string; // prstGeom preset (ellipse / triangle / rightArrow / chevron …). undefined ⇒ rect.
  path?: string; // custGeom → an SVG path drawn in a viewBox stretched to w×h (preserveAspectRatio=none)
  pathViewBox?: string; // "0 0 W H" for `path` (the custGeom path space)
  shadow?: DecoShadow;
  z?: number; // place in the stack of its layout or master (shape-walk.ts); absent = 0
}

/** Static (non-placeholder) text on a layout/master — design labels like a cover's "日付 / 部署 /
 *  作成者". PowerPoint renders these; the preview used to drop them (they're neither placeholders nor
 *  filled decorations). */
export interface StaticText {
  text: string;
  style: PlaceholderStyle;
  flow?: StaticTextFlow; // #987: its own typefaces, and whether it is one line / cut at its box
  rot?: number; // #1119: degrees clockwise about the box's centre
  z?: number; // as in DecoShape
}

/** A picture (logo/graphic) placed on a layout/master, or a shape filled with one, as a data-URI + rect (inches) so the preview
 *  can paint it. Lets a template's logo show in the WYSIWYG preview (it was dropped before). */
export interface ImageDeco extends DecoShape {
  x: number;
  y: number;
  w: number;
  h: number;
  src: string; // data:<mime>;base64,… (self-contained; no external fetch)
  crop?: { l: number; t: number; r: number; b: number }; // #1153: the share of the picture cut off at each edge (<a:srcRect>)
  tile?: { x: number; y: number; w: number; h: number }; // #1163: repeated at this size, one copy starting at x/y (inches from the box)
  alpha?: number; // #1153: absent = opaque
  rot?: number; // #1119: as in DecoRect
  level?: boolean; // #1163: the shape is turned, the picture in it is not
  flipH?: boolean;
  flipV?: boolean;
}

export interface LayoutInfo {
  index: number; // 1-based (slideLayout1.xml)
  name: string; // layout name from cSld
  placeholders: PlaceholderInfo[];
  decorations: DecoRect[]; // decorative shapes (backgrounds, bars, panels)
  images: ImageDeco[]; // <p:pic> logos/graphics on the layout (data URIs)
  staticTexts: StaticText[]; // non-placeholder text boxes (design labels)
  background?: string; // resolved layout <p:bg> SOLID fill (hex, no #); undefined = inherit master bg
  backgroundImage?: string; // layout <p:bg> PICTURE fill as a data: URI (full-bleed brand background)
  backgroundGradient?: string; // layout <p:bg> GRADIENT fill as a CSS linear-gradient
  takeawayBand?: TakeawayBand; // set per slide by takeaway-band.ts (#973), never by the loader
  hidesMasterShapes?: boolean; // #1135: showMasterSp="0" — the master's shapes, pictures and texts are not drawn here
  recolored?: MasterData; // #1188: its master read with the colour mapping the layout states, when that is a different one
  master?: MasterData; // #99: this layout's own master, when that is NOT the template's primary one (slide-masters.ts)
  kickerPlace?: KickerPlace; // #1335: on a layout without a Kicker box (kicker-place.ts)
  sourceGap?: number; // set per slide by source-room.ts: inches between the content area and the drawn source note
  sourceLeft?: number; // likewise: the left edge of that note under a card, when it is not the left edge of the text
  sourceRight?: number; // likewise: where that note ends, when it stands beside the page number
  arranged?: true; // set per slide (body-arrange-layout): how the text is divided is settled; its changed boxes must not be asked again
  sectionsOf?: { style: PlaceholderStyle; bodies: number }; // set per slide by body-sections.ts: the body box(es) its text was divided from
  rules?: { x: number; y: number; w: number; h: number; color: string }[]; // set per slide: thin lines between the sections of the body
  subtitleBand?: SubtitleBand; // set per slide by subtitle-band.ts (#1110), never by the loader
  slidePanels?: DecoRect[]; // set per slide by panel-fit.ts, never by the loader: panels drawn behind everything on the slide
}

export interface MasterStyle {
  fontSize: number;
  fontColor: string;
  fontName: string;
  eaFontName?: string; // <a:ea> East-Asian typeface (#192/#115-a)
  bold: boolean;
  align: string;
  bulletChar: string; // lvl1 bullet glyph; "" = buNone / none
  // lvl2pPr/lvl3pPr/lvl4pPr <a:defRPr sz> from bodyStyle, index 0..2 (#103 nested bullets, preview
  // only — the PPTX export never pins these, PowerPoint resolves lvl="1..3" from the master itself,
  // same as lvl1/master-font-inherit). undefined entry ⇒ the master doesn't style that level.
  levelFontSizes?: (number | undefined)[];
  levelSpacing?: LevelSpacing[]; // #954
  levelMarks?: LevelMark[];
}

/** What a slide master and its theme give the pages on it. */
export interface MasterData {
  masterTitleStyle: MasterStyle;
  masterBodyStyle: MasterStyle;
  masterBgColor: string; // hex without #, from theme bg1/lt1
  masterBackgroundImage?: string; // the master's OWN <p:bg> picture fill as a data: URI (base layer)
  masterBackgroundGradient?: string; // the master's OWN <p:bg> gradient fill as a CSS linear-gradient
  masterDecorations: DecoRect[]; // the master's OWN non-placeholder shapes (logos/bars) — a base layer
                                 // shown UNDER every layout (the preview never read these before)
  masterStaticTexts: StaticText[]; // the master's own static text labels (base layer)
  masterImages: ImageDeco[]; // the master's own <p:pic> logos/graphics (base layer, data URIs)
  themeColors: Record<string, string>; // scheme token → hex (bg1/bg2/tx1/tx2/accent1-6…), clrMap-resolved
  themeFonts: ThemeFonts; // theme fontScheme major/minor typefaces — resolves +mj-lt/+mn-lt references
}

/** The master fields are the PRIMARY master's; a layout of another master carries its own (LayoutInfo.master, #99). */
export interface TemplateData extends MasterData {
  layouts: LayoutInfo[];
  zip: JSZip; // retained for PPTX assembly
  presentationXml: string;
  /** The slide size in inches, only when it is not the canonical 13.333×7.5 (4:3, A4, …), so that preview, HTML, PDF and PNG take the PPTX's shape (#1087). */
  slideSize?: { w: number; h: number };
  presentationRels: string;
  contentTypes: string;
  styleDensity?: StyleDensity; // #596: the preset's density/targets from docProps/custom.xml (style-meta.ts); absent = no targets
}

/** The theme's fontScheme typefaces, used to resolve `+mj-lt`/`+mn-lt` master references to real names. */
export interface ThemeFonts {
  majorLatin?: string;
  minorLatin?: string;
  majorEa?: string; // East-Asian (CJK) — often the visible font for Japanese text
  minorEa?: string;
  majorJpan?: string; // <a:font script="Jpan"> — the Japanese font when the <a:ea> slot is empty (#605)
  minorJpan?: string;
}

/** Read the theme fontScheme so a master placeholder that fonts via `+mj-lt` (a theme reference, not a
 *  real typeface) can be resolved to the actual font name at Re-make time and in the intake summary. */
function extractThemeFonts(themeXml: string): ThemeFonts {
  const block = (tag: string) => themeXml.match(new RegExp(`<a:${tag}>[\\s\\S]*?</a:${tag}>`))?.[0] ?? "";
  const face = (blk: string, kind: string) => blk.match(new RegExp(`<a:${kind}[^>]*typeface="([^"]*)"`))?.[1] || undefined;
  const jpan = (blk: string) => blk.match(/<a:font\b(?=[^>]*\bscript="Jpan")[^>]*\btypeface="([^"]*)"/)?.[1] || undefined;
  const major = block("majorFont"), minor = block("minorFont");
  return {
    majorLatin: face(major, "latin"), minorLatin: face(minor, "latin"),
    majorEa: face(major, "ea"), minorEa: face(minor, "ea"),
    majorJpan: jpan(major), minorJpan: jpan(minor),
  };
}

// ── Namespace normalization ──

/** A `xmlns:<prefix>="…"` declaration INCLUDING its leading whitespace — leaving the space behind
 *  turned `<a:solidFill xmlns:ns4="…">` into `<a:solidFill >`, which the exact-tag regexes below
 *  (`/<a:solidFill>/`, `/<a:prstGeom prst="/`) never match, so such shapes were silently dropped (#416). */
function nsDeclRe(prefix: string): RegExp {
  return new RegExp(`\\s+xmlns:${prefix}="[^"]*"`, "g");
}

function normalizeNs(xml: string): string {
  let r = xml;
  // Map all ns0-ns9 prefixes. Detect which maps to which namespace.
  // Common: ns0 = presentationml (p:), ns1/ns2/ns3/ns4 = drawingml (a:)
  // We normalize everything to p: and a:
  for (let i = 0; i <= 9; i++) {
    const prefix = `ns${i}`;
    // Check if this prefix is used for presentationml
    if (r.includes(`xmlns:${prefix}="http://schemas.openxmlformats.org/presentationml`)) {
      r = r.split(`<${prefix}:`).join("<p:");
      r = r.split(`</${prefix}:`).join("</p:");
      r = r.replace(nsDeclRe(prefix), "");
    }
    // Check if this prefix is used for drawingml
    if (r.includes(`xmlns:${prefix}="http://schemas.openxmlformats.org/drawingml`)) {
      r = r.split(`<${prefix}:`).join("<a:");
      r = r.split(`</${prefix}:`).join("</a:");
      r = r.replace(nsDeclRe(prefix), "");
    }
  }
  // Fallback: if still has ns0-ns4, apply common mapping
  r = r.replace(/<ns0:/g, "<p:").replace(/<\/ns0:/g, "</p:");
  r = r.replace(/<ns1:/g, "<a:").replace(/<\/ns1:/g, "</a:");
  r = r.replace(/<ns2:/g, "<a:").replace(/<\/ns2:/g, "</a:");
  r = r.replace(/<ns3:/g, "<a:").replace(/<\/ns3:/g, "</a:");
  r = r.replace(/<ns4:/g, "<a:").replace(/<\/ns4:/g, "</a:");
  return r;
}

// ── EMU to inches ──

const EMU_PER_INCH = 914400;
function emuToInch(emu: string | undefined): number {
  return emu ? parseInt(emu) / EMU_PER_INCH : 0;
}

// ── Theme color resolution (schemeClr → hex) ──

/**
 * token → hex from the theme clrScheme, plus the master clrMap aliases (bg1/tx1/bg2/tx2 point at
 * scheme slots). Needed because most real templates color TEXT via `schemeClr` (a theme reference),
 * not an explicit `srgbClr`. Without this, such a title/body color can't be read and falls back to
 * the master default (which for titles is WHITE) → a white-on-white, invisible title in the preview.
 */
function buildThemeColors(themeXml: string, masterXml: string): Record<string, string> {
  const scheme = themeXml.match(/<a:clrScheme[\s\S]*?<\/a:clrScheme>/)?.[0] ?? "";
  const colors: Record<string, string> = {};
  for (const m of scheme.matchAll(/<a:(dk1|lt1|dk2|lt2|accent[1-6]|hlink|folHlink)>([\s\S]*?)<\/a:\1>/g)) {
    const hex = m[2].match(/lastClr="([A-Fa-f0-9]{6})"/)?.[1] ?? m[2].match(/srgbClr val="([A-Fa-f0-9]{6})"/)?.[1];
    if (hex) colors[m[1]] = hex.toUpperCase();
  }
  const clrMap = masterXml.match(/<(?:p:clrMap|a:overrideClrMapping)\b[^>]*\/>/)?.[0] ?? "";
  for (const alias of ["bg1", "tx1", "bg2", "tx2"]) {
    const slot = clrMap.match(new RegExp(`\\b${alias}="(\\w+)"`))?.[1];
    if (slot && colors[slot]) colors[alias] = colors[slot];
  }
  return colors;
}

/** The <a:rPr>/<a:defRPr> blocks that carry a shape's LEVEL-1 text run properties (size/color/bold/
 *  font): an actual paragraph run's rPr, then the lstStyle <a:lvl1pPr>'s defRPr. Scoping here is what
 *  makes the read robust: a template may author deeper lvl2-9 defaults BEFORE lvl1, so a naive
 *  "first defRPr / first color anywhere" grabs the wrong level. Returns { run, lvl1DefRPr, lvl1 }. */
function level1TextSources(sp: string): { run: string; lvl1DefRPr: string; lvl1: string } {
  const run = sp.match(/<a:rPr\b[\s\S]*?<\/a:rPr>|<a:rPr\b[^>]*\/>/)?.[0] ?? "";
  const lvl1 = sp.match(/<a:lvl1pPr\b[\s\S]*?<\/a:lvl1pPr>/)?.[0] ?? "";
  const lvl1DefRPr = lvl1.match(/<a:defRPr\b[\s\S]*?<\/a:defRPr>|<a:defRPr\b[^>]*\/>/)?.[0] ?? "";
  return { run, lvl1DefRPr, lvl1 };
}

/**
 * A shape's TEXT color. Prefer the LEVEL-1 run color (an actual run's rPr, else the lvl1pPr defRPr) —
 * scoped so a deeper lvl2-9 default or the shape's own fill can't hijack it. Falls back to the old
 * "first srgb / first scheme outside spPr" for simple shapes (master placeholders, static labels)
 * whose color isn't in a lvl1/run scope. undefined → the caller uses the master/default color.
 */
function extractTextColor(sp: string, theme: Record<string, string>): string | undefined {
  const { run, lvl1DefRPr } = level1TextSources(sp);
  const scoped = resolveColor(parseColorRef(run), { theme }) ?? resolveColor(parseColorRef(lvl1DefRPr), { theme });
  if (scoped) return scoped;
  // Never the shape's own fill / outline — nor the unused a14:hiddenFill (white) that PowerPoint leaves in <p:spPr>
  // when it converts an old .ppt (#1086).
  const spPrBlk = propBlock(sp, "p:spPr"); // attribute-tolerant (#225)
  // Nor <p:style>, whose colours are the shape's own but for <a:fontRef>, the colour of a text that states none (#1153).
  const style = sp.match(/<p:style>[\s\S]*?<\/p:style>/)?.[0] ?? "";
  const txScope = withoutMarkColor((spPrBlk ? sp.replace(spPrBlk, "") : sp).replace(style, ""));
  const srgb = txScope.match(/srgbClr val="([A-Fa-f0-9]{6})"/)?.[1];
  if (srgb) return srgb;
  return resolveColor(parseColorRef(txScope), { theme }) ?? resolveColor(parseColorRef(style.match(/<a:fontRef\b[\s\S]*?<\/a:fontRef>/)?.[0] ?? ""), { theme });
}

/**
 * A layout/master's own `<p:bg>` fill as hex, or undefined (inherit). Handles the two common forms:
 * `<p:bgPr><a:solidFill>` (explicit srgbClr or a theme schemeClr) and `<p:bgRef><a:schemeClr>` (a
 * theme fill-style reference — for the standard solid style the referenced color IS the schemeClr
 * token, so resolving the token is correct). Design like a full-bleed cover panel lives HERE, not in
 * a shape, so the preview must read it to match the export.
 */
function extractBackground(xml: string, theme: Record<string, string>): string | undefined {
  const bg = xml.match(/<p:bg>[\s\S]*?<\/p:bg>/)?.[0];
  return bg ? resolveColor(parseColorRef(bg), { theme }) : undefined;
}

// ── Extract master style from titleStyle or bodyStyle XML ──

/** A `<a:ea>` typeface value starting with "+" (e.g. "+mj-ea") is an UNRESOLVED theme fontScheme
 *  reference, not a real font name. Unlike `<a:latin>` (kept raw here by an existing, tested
 *  contract — resolveFontToken in master-remake.ts is the documented place that resolves it, e.g.
 *  for masterToTemplateSpec), `eaFontName` is a NEW field (#192/#115-a) feeding straight into
 *  cjkFontFamily's font-family CSS, so it is guarded at the source instead of inheriting the same
 *  raw-token behavior. */
function resolvedEaTypeface(m: RegExpMatchArray | null): string | undefined {
  return m && !m[1].startsWith("+") ? m[1] : undefined;
}

/** lvl2pPr/lvl3pPr/lvl4pPr `<a:defRPr sz>` from a lstStyle-shaped XML fragment (master bodyStyle, or a
 *  placeholder's own lstStyle) → per-level (1-3) font size in points, index 0=level1(lvl2pPr)…
 *  2=level3(lvl4pPr). An undefined entry means that level isn't explicitly styled there (#103). */
function parseLevelFontSizes(xml: string): (number | undefined)[] {
  return [2, 3, 4].map((n) => {
    const block = xml.match(new RegExp(`<a:lvl${n}pPr\\b[\\s\\S]*?<\\/a:lvl${n}pPr>`))?.[0];
    const sz = block?.match(/defRPr[^>]*sz="(\d+)"/)?.[1];
    return sz ? parseInt(sz) / 100 : undefined;
  });
}

function parseMasterStyle(xml: string | undefined, fallback: MasterStyle, theme: Record<string, string>): MasterStyle {
  if (!xml) return fallback;
  const szMatch = xml.match(/defRPr[^>]*sz="(\d+)"/);
  const text = withoutMarkColor(xml);
  const srgb = text.match(/srgbClr val="([A-Fa-f0-9]{6})"/)?.[1];
  const fontColor = level1TextColor(xml, theme) ?? srgb ?? resolveColor(parseColorRef(text), { theme }) ?? fallback.fontColor;
  const fontMatch = xml.match(/<a:latin typeface="([^"]+)"/);
  const eaFontName = resolvedEaTypeface(xml.match(/<a:ea typeface="([^"]+)"/));
  const alignMatch = xml.match(/algn="(\w+)"/);
  const lvl1 = xml.match(/<a:lvl1pPr\b[\s\S]*?<\/a:lvl1pPr>/)?.[0] ?? xml;
  const levelMarks = parseLevelMarks(xml, theme);
  return {
    fontSize: szMatch ? parseInt(szMatch[1]) / 100 : fallback.fontSize,
    fontColor,
    fontName: fontMatch ? fontMatch[1] : fallback.fontName,
    eaFontName: eaFontName ?? fallback.eaFontName,
    bold: /<a:defRPr\b[^>]*\bb="1"/.test(lvl1), // #1091: no b = regular weight, never the fallback
    align: alignMatch ? alignMatch[1] : fallback.align,
    bulletChar: markGlyph(levelMarks[0]),
    levelFontSizes: parseLevelFontSizes(xml),
    levelSpacing: parseLevelSpacing(xml),
    levelMarks,
  };
}

/** The master's body style as a placeholder gets it: the list style of the master placeholder it inherits from sits
 *  between the master's bodyStyle and the layout's own. Many templates state their levels only there. */
function throughMasterBox(master: MasterStyle, lstStyle: string | undefined, theme: Record<string, string>): MasterStyle {
  if (!lstStyle) return master;
  const { lvl1DefRPr } = level1TextSources(lstStyle);
  const sizes = parseLevelFontSizes(lstStyle);
  const sz = lvl1DefRPr.match(/\bsz="(\d+)"/)?.[1];
  return {
    ...master,
    fontSize: sz ? parseInt(sz) / 100 : master.fontSize,
    fontName: lvl1DefRPr.match(/<a:latin typeface="([^"]+)"/)?.[1] ?? master.fontName,
    eaFontName: resolvedEaTypeface(lvl1DefRPr.match(/<a:ea typeface="([^"]+)"/)) ?? master.eaFontName,
    levelFontSizes: sizes.map((s, i) => s ?? master.levelFontSizes?.[i]),
    levelSpacing: parseLevelSpacing(lstStyle, master.levelSpacing),
    levelMarks: parseLevelMarks(lstStyle, theme, master.levelMarks),
  };
}

// ── Master placeholder style (for inheritance) ──

interface Geom { x: number; y: number; w: number; h: number; fontSize?: number; fontColor?: string; insets?: TextInsets; text: StatedText; lstStyle?: string }

/** The master's geometry + font per placeholder TYPE. A layout placeholder that omits its own xfrm
 *  inherits position/size (and, when it also omits its own font, the size/color) from the master
 *  placeholder of the SAME TYPE — the OOXML rule. Without this, footer/date/number chrome collapses
 *  to 0×0 AND picks up the generic body font (e.g. 32pt in a 0.4" box → overflow) instead of the
 *  master placeholder's real 12pt. */
function extractMasterPlaceholderGeometry(masterXml: string, theme: Record<string, string>): Record<string, Geom> {
  const out: Record<string, Geom> = {};
  for (const sp of normalizeNs(masterXml).match(/<p:sp>[\s\S]*?<\/p:sp>/g) || []) {
    const phTag = sp.match(/<p:ph([^/>]*)\/?>/);
    if (!phTag) continue;
    const type = phTag[1].match(/type="(\w+)"/)?.[1] ?? "body";
    const off = sp.match(/<a:off x="(-?\d+)" y="(-?\d+)"/);
    const ext = sp.match(/<a:ext cx="(\d+)" cy="(\d+)"/);
    if (!off || !ext) continue;
    const sz = sp.match(/<a:(?:defRPr|rPr)[^>]*\bsz="(\d+)"/)?.[1];
    out[type] = {
      x: emuToInch(off[1]), y: emuToInch(off[2]), w: emuToInch(ext[1]), h: emuToInch(ext[2]),
      fontSize: sz ? parseInt(sz) / 100 : undefined,
      fontColor: extractTextColor(sp, theme),
      insets: textInsets(sp),
      text: statedText(sp),
      lstStyle: sp.match(/<a:lstStyle>[\s\S]*?<\/a:lstStyle>/)?.[0],
    };
  }
  return out;
}

/** The master placeholder whose insets (#966) and text properties (#1091) a layout placeholder of this type inherits. */
function masterParent(phType: string, masterGeom: Record<string, Geom>): Geom | undefined {
  return masterGeom[phType] ?? masterGeom[masterParentType(phType)];
}

// ── Extract style from shape XML, merging with master defaults ──

function extractStyle(sp: string, masterTitle: MasterStyle, masterBody: MasterStyle, theme: Record<string, string>, masterGeom: Record<string, Geom>, xf: Xf = IDENTITY_XF): PlaceholderStyle {
  // Determine if this is a title-type placeholder
  const phType = sp.match(/<p:ph[^>]*type="(\w+)"/)?.[1] || "body";
  const isTitle = phType === "ctrTitle" || phType === "title";
  const isPh = sp.includes("<p:ph");
  const parent = isPh ? masterParent(phType, masterGeom) : undefined;
  const master = throughMasterBox(isTitle ? masterTitle : masterBody, parent?.lstStyle, theme);

  // Position and size from xfrm; when absent, INHERIT the master placeholder's box (by type).
  const offMatch = sp.match(/<a:off x="(-?\d+)" y="(-?\d+)"/);
  const extMatch = sp.match(/<a:ext cx="(\d+)" cy="(\d+)"/);
  const inh = (!offMatch || !extMatch) ? (masterGeom[phType] ?? (isTitle ? masterGeom.title : undefined)) : undefined;

  // Font run properties: prefer the LEVEL-1 sources (actual run rPr, then lvl1pPr defRPr) so a lvl2-9
  // default authored BEFORE lvl1 can't be grabbed; then fall back to the shape's first defRPr/rPr
  // (catches a size held outside a lvl1 block), then the master. The scoped-first order is the fix;
  // the broad fallback preserves values the old code found.
  const { run, lvl1DefRPr } = level1TextSources(sp);
  const szMatch = run.match(/\bsz="(\d+)"/) || lvl1DefRPr.match(/\bsz="(\d+)"/) || sp.match(/<a:defRPr[^>]*\bsz="(\d+)"/) || sp.match(/<a:rPr[^>]*\bsz="(\d+)"/);
  // #1091: a placeholder's bold / alignment = its own list style (b="0" beats a bold master),
  // else its master placeholder's, else the master style.
  const own = statedText(sp);
  const runBold = !isPh && (/\bb="1"/.test(run) || /<a:rPr[^>]*\bb="1"/.test(sp));
  const textColor = extractTextColor(sp, theme);
  const fontMatch = run.match(/<a:latin typeface="([^"]+)"/) || lvl1DefRPr.match(/<a:latin typeface="([^"]+)"/) || sp.match(/<a:latin typeface="([^"]+)"/);
  const eaFontName =
    resolvedEaTypeface(run.match(/<a:ea typeface="([^"]+)"/)) ??
    resolvedEaTypeface(lvl1DefRPr.match(/<a:ea typeface="([^"]+)"/)) ??
    resolvedEaTypeface(sp.match(/<a:ea typeface="([^"]+)"/));
  // Alignment for level-1 text: a paragraph's own <a:pPr>, else the list style's (statedText). Deliberately NOT
  // lvl2-9 — templates may author them BEFORE lvl1, so a naive "first pPr-like" match grabbed a lvl2 center align.
  const align = sp.match(/<a:pPr\b[^>]*algn="(\w+)"/)?.[1] ?? own.align ?? parent?.text.align ?? master.align;

  // Bullets: each level's own, through master and layout (title placeholders never bullet). The sample text's own <a:pPr>
  // is not read: it stays on the layout, and a slide's text never gets it.
  const levelMarks = isTitle ? undefined : parseLevelMarks(sp, theme, master.levelMarks);
  const bulletChar = markGlyph(levelMarks?.[0]);

  // Own xfrm → composed through `xf` (identity for a top-level shape; a group's composed child→slide
  // transform when this shape sits inside a `<p:grpSp>` — see shape-walk.ts). Inherited master
  // geometry is already slide-space (masters don't nest in groups), so it bypasses `xf`.
  const geom = offMatch && extMatch
    ? transformRect(xf, +offMatch[1], +offMatch[2], +extMatch[1], +extMatch[2])
    : { x: inh?.x ?? 0, y: inh?.y ?? 0, w: inh?.w ?? 0, h: inh?.h ?? 0 };

  const fontSize = szMatch ? parseInt(szMatch[1]) / 100 : (inh?.fontSize ?? master.fontSize);
  // Nested-bullet sizes (#103): this shape's OWN lstStyle wins, else the master bodyStyle's, else a
  // step-down computed from THIS placeholder's level-1 size (not the master's — a resized title-adjacent
  // body should shrink its nested levels off its own base, matching how lvl1 itself is resolved above).
  const ownLevelSizes = parseLevelFontSizes(sp);
  const levelFontSizes = [0, 1, 2].map(
    (i) => ownLevelSizes[i] ?? master.levelFontSizes?.[i] ?? nestedLevelFontSize(fontSize, i + 1),
  );

  return {
    x: geom.x,
    y: geom.y,
    w: geom.w,
    h: geom.h,
    fontSize,
    fontColor: textColor ?? (inh ?? parent)?.fontColor ?? master.fontColor,
    fontName: fontMatch ? fontMatch[1] : master.fontName,
    eaFontName: eaFontName ?? master.eaFontName,
    bold: runBold || (own.bold ?? parent?.text.bold ?? master.bold),
    align,
    bulletChar,
    levelFontSizes,
    levelSpacing: parseLevelSpacing(sp, master.levelSpacing),
    levelMarks,
    insets: textInsets(sp, parent?.insets),
  };
}

// ── Extract decorative rects from layout XML ──

/** solidFill color (srgbClr / theme schemeClr) of a fragment, or undefined — via the shared resolver. */
function solidFillColor(fragment: string, theme: Record<string, string>): string | undefined {
  const solid = fragment.match(/<a:solidFill>[\s\S]*?<\/a:solidFill>/)?.[0];
  return solid ? resolveColor(parseColorRef(solid), { theme }) : undefined;
}

/** The part of <p:spPr> that says how the inside is filled: neither the outline nor the shadow. */
const fillRegionOf = (spPr: string): string => spPr.split(/<a:(?:ln|effectLst)\b/)[0];

/** The shape's OWN fill color — scoped to the fill region BEFORE <a:ln>, so a noFill shape's LINE
 *  color (or a text run's color) is never mistaken for the fill. undefined = noFill / no fill. */
function shapeFillColor(spPr: string, theme: Record<string, string>): string | undefined {
  const fillRegion = fillRegionOf(spPr);
  if (/<a:noFill\s*\/>/.test(fillRegion)) return undefined;
  return solidFillColor(fillRegion, theme);
}

/** The shape's outline (inside <a:ln>), or undefined for noFill / no line. A gradient one is drawn in its first colour. */
function shapeLine(spPr: string, theme: Record<string, string>): { color: string; alpha?: number } | undefined {
  const ln = spPr.match(/<a:ln\b[^>]*>[\s\S]*?<\/a:ln>/)?.[0];
  if (!ln) return undefined;
  const color = solidFillColor(ln, theme) ?? gradFillCss(ln, theme)?.first;
  const alpha = fillAlpha(ln);
  return color ? { color, ...(alpha < 1 ? { alpha } : {}) } : undefined;
}

/** The outline of a shape or picture that is not a plain rectangle, and its shadow (#1163). */
function decoShape(spPr: string, ext: { cx: number; cy: number }, r: { w: number; h: number; rot: number }, theme: Record<string, string>): DecoShape {
  const prst = spPr.match(/<a:prstGeom prst="(\w+)"/)?.[1];
  const cust = !prst || prst === "custGeom" ? customPath(spPr, ext) : presetPath(spPr, ext);
  const corners = cornerRadii(spPr, r.w, r.h);
  const shadow = outerShadow(spPr, theme, r.rot);
  return {
    ...(prst === "roundRect" ? { radius: roundRectRadius(spPr, r.w, r.h) } : {}), // #1028; an ellipse is drawn as one
    ...(corners ? { corners } : prst && prst !== "rect" && prst !== "roundRect" ? { prst } : {}),
    ...(cust ? { path: cust.path, pathViewBox: cust.viewBox } : {}),
    ...(shadow ? { shadow } : {}),
  };
}

/** One panel/bar/card (<p:sp>) → a DecoRect, its off/ext mapped through `xf` (identity for a top-level
 *  shape; a group's composed transform for a child). undefined = a placeholder or a bare text box. */
function spToDeco(sp: string, theme: Record<string, string>, styles: ShapeStyles, xf: Xf): DecoRect | undefined {
  if (sp.includes("<p:ph")) return undefined; // placeholders are rendered separately
  const spPr = withThemeStyle(propBlock(sp, "p:spPr") ?? "", sp, styles);
  const offMatch = spPr.match(/<a:off x="(-?\d+)" y="(-?\d+)"/);
  const extMatch = spPr.match(/<a:ext cx="(\d+)" cy="(\d+)"/);
  if (!offMatch || !extMatch) return undefined;

  const fill = shapeFillColor(spPr, theme);
  const line = shapeLine(spPr, theme);
  const border = line && line.color + (line.alpha === undefined ? "" : Math.round(line.alpha * 255).toString(16).padStart(2, "0").toUpperCase());
  const own = parseSpin(spPr);
  if (line && /<a:prstGeom prst="(?:line|straightConnector1)"/.test(spPr)) {
    const slanted = slantedLine(spPr, placeShape(xf, +offMatch[1], +offMatch[2], +extMatch[1], +extMatch[2], own), line.color);
    if (slanted) return { ...slanted, ...line };
  }
  // A gradient-filled panel/bar has no solidFill → scope to the fill region (before <a:ln>) so a
  // gradient LINE isn't mistaken for the fill, and keep the shape instead of dropping it (A3).
  const region = fillRegionOf(spPr);
  const grad = fill ? undefined : gradFillCss(region, theme);
  const alpha = fill || grad ? fillAlpha(region) : 1;
  const lnW = spPr.match(/<a:ln\b[^>]*\bw="(\d+)"/)?.[1];
  if (!fill && !border && !grad) return undefined; // a noFill text box with no outline is not decoration

  const r = placeShape(xf, +offMatch[1], +offMatch[2], +extMatch[1], +extMatch[2], own);
  const adj = presetAdj(spPr);
  const shape = decoShape(spPr, { cx: +extMatch[1], cy: +extMatch[2] }, r, theme);
  return {
    x: r.x, y: r.y, w: r.w, h: r.h,
    color: fill ?? grad?.first ?? "FFFFFF", // gradient → first stop (SVG shapes)
    ...(!fill && !grad && !/<a:(?:patt|grp)Fill\b/.test(region) ? { hollow: true } : {}),
    ...(alpha < 1 ? { alpha } : {}),
    border,
    ...(border && lnW && lnW !== "12700" ? { borderWidth: emuToInch(lnW) } : {}),
    ...shape,
    ...(shape.prst === "triangle" && adj !== undefined && adj !== 50000 ? { apex: Math.max(0, Math.min(1, adj / 100000)) } : {}),
    ...(grad ? { gradient: grad.css } : {}),
    ...spinFields(r),
  };
}

/** Only what is set, so an upright shape carries no extra field. */
const spinFields = (s: Spin) => ({ ...(s.flipH ? { flipH: true } : {}), ...(s.flipV ? { flipV: true } : {}), ...(s.rot ? { rot: s.rot } : {}) });

/** One connector line (<p:cxnSp>) → a DecoRect, mapped through `xf`. A horizontal line has cy=0, so
 *  give it a visible thickness from <a:ln w>. Colored by the LINE fill, not a shape fill. #1119: a slanted one is
 *  drawn from end to end (deco-line.ts); an elbow or curved connector as the straight line between its ends. */
function cxnToDeco(cx: string, theme: Record<string, string>, styles: ShapeStyles, xf: Xf): DecoRect | undefined {
  const spPr = withThemeStyle(propBlock(cx, "p:spPr") ?? cx, cx, styles);
  const offMatch = spPr.match(/<a:off x="(-?\d+)" y="(-?\d+)"/);
  const extMatch = spPr.match(/<a:ext cx="(\d+)" cy="(\d+)"/);
  const line = shapeLine(spPr, theme);
  if (!offMatch || !extMatch || !line) return undefined;
  const placed = placeShape(xf, +offMatch[1], +offMatch[2], +extMatch[1], +extMatch[2], parseSpin(spPr));
  const slanted = slantedLine(spPr, placed, line.color);
  if (slanted) return { ...slanted, ...line };
  const thick = lineWidth(spPr);
  const r = lineBounds(placed); // a horizontal line turned 90° is a vertical one
  return { x: r.x, y: r.y, w: Math.max(r.w, thick), h: Math.max(r.h, thick), ...line };
}

/** The filled shapes and lines of a layout or master, from the one at the bottom of the stack up. */
function extractDecorations(shapes: readonly DrawnShape[], theme: Record<string, string>, styles: ShapeStyles): DecoRect[] {
  return shapes.flatMap(({ kind, xml, xf, z }) => {
    const d = kind === "sp" ? spToDeco(xml, theme, styles, xf) : kind === "cxnSp" ? cxnToDeco(xml, theme, styles, xf) : undefined;
    return d ? [{ ...d, z }] : [];
  });
}

/** Extract `<p:pic>` images (logos/graphics), and shapes filled with a picture (#1163), from a layout/master part as data-URI ImageDecos, so the
 *  preview can paint them (they were dropped before → a template's logo never showed). Resolves each
 *  pic's blip through the part's .rels to the ppt/media/ bytes via the shared `resolveBlipFillSrc`,
 *  which prefers the primary blip but falls back to the `svgBlip` SVG when the primary is a non-web
 *  format (EMF/WMF/wdp) a browser can't paint (A2). `relDir` is the part's dir (e.g. "ppt/slideLayouts")
 *  so a "../media/x" target resolves. Async (reads media bytes). Safe: emits a self-contained data:
 *  URI (no external fetch); raster loads inertly, and svg in an <img> can't run script. */
async function extractImages(shapes: readonly DrawnShape[], theme: Record<string, string>, styles: ShapeStyles, relsXml: string, relDir: string, zip: JSZip): Promise<ImageDeco[]> {
  const relMap = buildRelMap(relsXml);
  const out: ImageDeco[] = [];
  for (const { kind, xml, xf, z } of shapes) {
    const own = propBlock(xml, "p:spPr") ?? "";
    if (kind === "cxnSp" || (kind === "sp" && (xml.includes("<p:ph") || !/<a:blipFill\b/.test(fillRegionOf(own))))) continue;
    const blip = kind === "pic" ? xml.slice(0, xml.indexOf("<p:spPr")) : fillRegionOf(own);
    const off = own.match(/<a:off x="(-?\d+)" y="(-?\d+)"/);
    const ext = own.match(/<a:ext cx="(\d+)" cy="(\d+)"/);
    if (!off || !ext) continue;
    const src = await resolveBlipFillSrc(blip, relMap, relDir, zip);
    if (!src) continue;
    const { x, y, w, h, ...spin } = placeShape(xf, +off[1], +off[2], +ext[1], +ext[2], parseSpin(own));
    const tile = pictureTile(blip, src, w, h);
    const crop = tile ? undefined : pictureCrop(blip);
    const amt = blip.match(/<a:alphaModFix\b[^>]*\bamt="(\d+)"/)?.[1];
    out.push({
      x, y, w, h, src, z,
      ...(crop ? { crop } : {}), ...(tile ? { tile } : {}),
      ...(amt && amt !== "100000" ? { alpha: Number(amt) / 100000 } : {}),
      ...decoShape(withThemeStyle(own, xml, styles), { cx: +ext[1], cy: +ext[2] }, { w, h, rot: spin.rot }, theme),
      ...spinFields(spin),
      // rotWithShape left out = the picture stays level (LibreOffice reads it so too).
      ...(kind === "sp" && spin.rot && !/<a:blipFill\b[^>]*\brotWithShape="(?:1|true)"/.test(blip) ? { level: true } : {}),
    });
  }
  return out;
}

/** Non-placeholder shapes that carry TEXT (design labels like a cover's "日付 / 部署 / 作成者").
 *  Their box + font resolve through the SAME extractStyle as placeholders (so inherited geometry/
 *  font/color work), and the text is the concatenated runs. A group moves and scales the box, never
 *  the font size: PowerPoint itself does not scale a group child's font with the group's box (#142). */
function extractStaticTexts(
  shapes: readonly DrawnShape[],
  masterTitle: MasterStyle,
  masterBody: MasterStyle,
  theme: Record<string, string>,
  masterGeom: Record<string, Geom>,
): StaticText[] {
  const out: StaticText[] = [];
  for (const { kind, xml: sp, xf, z } of shapes) {
    if (kind !== "sp" || sp.includes("<p:ph")) continue; // placeholders are rendered separately
    const text = (sp.match(/<a:t>([^<]*)<\/a:t>/g) || []).map((m) => m.replace(/<\/?a:t>/g, "")).join("");
    if (!text.trim()) continue; // a pure fill shape (no text) is a decoration, not static text
    const style = extractStyle(sp, masterTitle, masterBody, theme, masterGeom, xf);
    const off = sp.match(/<a:off x="(-?\d+)" y="(-?\d+)"/), ext = sp.match(/<a:ext cx="(\d+)" cy="(\d+)"/);
    const placed = off && ext ? placeShape(xf, +off[1], +off[2], +ext[1], +ext[2], parseSpin(sp)) : undefined;
    const box = placed && { x: placed.x, y: placed.y, w: placed.w, h: placed.h }; // #1119: a turned group moves it
    const rot = placed ? textAngle(sp, placed) : 0;
    out.push({ text, z, style: { ...style, ...box }, flow: staticTextFlow(sp, text, { ...style, ...box }), ...(rot ? { rot } : {}) });
  }
  return out;
}

// ── Extract placeholders from layout XML ──

function extractPlaceholders(
  layoutXml: string,
  masterTitle: MasterStyle,
  masterBody: MasterStyle,
  theme: Record<string, string>,
  masterGeom: Record<string, Geom>,
): PlaceholderInfo[] {
  const normalized = normalizeNs(layoutXml);
  const shapes = normalized.match(/<p:sp>[\s\S]*?<\/p:sp>/g) || [];
  const placeholders: PlaceholderInfo[] = [];

  for (const sp of shapes) {
    const phTag = sp.match(/<p:ph([^/]*?)\/?>/)
    if (!phTag) continue; // decorative shape, skip

    const attrs = phTag[1];
    const idxMatch = attrs.match(/idx="(\d+)"/);
    const typeMatch = attrs.match(/type="(\w+)"/);
    const nameMatch = sp.match(/cNvPr[^>]*name="([^"]*)"/);

    const idx = idxMatch ? idxMatch[1] : "0";
    // A typeless <p:ph> stays "" (a sentinel) — do NOT fabricate "body". Defaulting to
    // "body" erased the title/subtitle distinction and dropped content on masters whose
    // placeholders omit type (see placeholderRole's recovery tiers + assessTemplateHealth).
    const type = typeMatch ? typeMatch[1] : "";
    const name = nameMatch ? nameMatch[1] : "";
    const style = extractStyle(sp, masterTitle, masterBody, theme, masterGeom);
    // #293: recover a built-in layout's declared role from its descr marker (absent on any
    // third-party master — they never carry it, so builtinRole stays undefined there).
    const descrMatch = sp.match(/cNvPr[^>]*descr="([^"]*)"/);
    const builtinRole = descrMatch?.[1].startsWith(BUILTIN_ROLE_DESCR_PREFIX)
      ? (descrMatch[1].slice(BUILTIN_ROLE_DESCR_PREFIX.length) as PlaceholderRole)
      : undefined;

    const anchor = statedText(sp).anchor ?? masterParent(type || "body", masterGeom)?.text.anchor;
    placeholders.push({ idx, type, name, shapeXml: sp, style, ...(builtinRole ? { builtinRole } : {}), ...(anchor && anchor !== "t" ? { anchor } : {}) });
  }

  // GUARDRAIL — a defective template may reuse a placeholder idx within one layout (OOXML requires
  // idx unique per layout; PowerPoint itself mis-binds duplicates). Our binding assumes uniqueness —
  // a duplicate makes buildFieldMap NON-injective (a 1:1 break). Keep the FIRST occurrence so the app
  // stays 1:1-robust on such masters; the later duplicate is dropped in-app (still inherited on
  // export). Deterministic by document order.
  const seen = new Set<string>();
  return placeholders.filter((p) => (seen.has(p.idx) ? false : (seen.add(p.idx), true)));
}

// ── Load one master ──

/** A master as the layouts on it are read: what pages take from it, plus what placeholders inherit. */
interface LoadedMaster {
  data: MasterData;
  geom: Record<string, Geom>; // inherited geometry + font
  shapeStyles: ShapeStyles; // #1153
  bodyStyleXml: string;
}

/** `colorMap`: the layout's <a:overrideClrMapping> to read the master with, in place of its own <p:clrMap> (#1188). */
async function loadMaster(zip: JSZip, part: MasterPart, ownTemplate: boolean, colorMap?: string): Promise<LoadedMaster> {
  const defaultStyle: MasterStyle = {
    fontSize: 14, fontColor: "1E293B", fontName: "Calibri", bold: false, align: "l", bulletChar: "",
  };
  const masterXml = await readEntryString(zip, masterPath(part.no), ZIP_LIMITS.xmlEntry);
  // Theme colors first — master + placeholder text may color via `schemeClr` (a theme reference),
  // which we resolve to hex so a theme-colored title isn't lost to the white master fallback.
  const themeXml = await readEntryString(zip, part.themePath, ZIP_LIMITS.xmlEntry);
  const themeColors = buildThemeColors(themeXml, colorMap ?? masterXml);
  const themeFonts = extractThemeFonts(themeXml);
  const shapeStyles = themeShapeStyles(themeXml);
  const titleStyleXml = masterXml.match(/<p:titleStyle>[\s\S]*?<\/p:titleStyle>/)?.[0];
  const bodyStyleXml = masterXml.match(/<p:bodyStyle>[\s\S]*?<\/p:bodyStyle>/)?.[0];
  const masterTitleStyle = parseMasterStyle(titleStyleXml, {
    ...defaultStyle, fontSize: 44, fontName: "Georgia", fontColor: "FFFFFF", eaFontName: themeFonts.majorEa,
  }, themeColors);
  const masterBodyStyle = parseMasterStyle(bodyStyleXml, { ...defaultStyle, eaFontName: themeFonts.minorEa }, themeColors);
  if (!ownTemplate && masterBodyStyle.levelSpacing) masterBodyStyle.levelSpacing = withoutLineSpacing(masterBodyStyle.levelSpacing);
  const geom = extractMasterPlaceholderGeometry(masterXml, themeColors);

  // ── Master background color ──
  // The master's OWN <p:bg> is authoritative (it resolves through the clrMap). A template can INVERT
  // the theme — CX Sample maps bg1→lt1=dark-navy while its real master bg is bg2→lt2=white — so
  // guessing from themeColors.bg1 paints inheriting content slides dark even though the master and the
  // exported PPTX are white. Read the real <p:bg> first; fall back to the theme's light slot only when
  // the master declares no background. (Layouts with their OWN <p:bg> already override this per-layout.)
  const masterBgColor = extractBackground(masterXml, themeColors) ?? themeColors.bg1 ?? themeColors.lt1 ?? "FFFFFF";
  // The master's OWN non-placeholder shapes (logos, header/footer bars) — the same extractor as the
  // layouts, run on the master. Shown as a base layer under every layout (previously never read).
  const shapes = drawnShapes(withoutHidden(normalizeNs(masterXml)));
  const masterDecorations = extractDecorations(shapes, themeColors, shapeStyles);
  const masterStaticTexts = extractStaticTexts(shapes, masterTitleStyle, masterBodyStyle, themeColors, geom);
  const masterRelsXml = (await zip.file(masterRelsPath(part.no))?.async("string")) ?? "";
  const masterRelMap = buildRelMap(masterRelsXml);
  const masterImages = await extractImages(shapes, themeColors, shapeStyles, masterRelsXml, "ppt/slideMasters", zip);
  // The master's OWN <p:bg> picture/gradient — shown as the base background under any layout that
  // doesn't declare its own (A1). Preview/HTML-only, same as masterBgColor.
  const masterBackgroundImage = await backgroundImageSrc(masterXml, masterRelMap, "ppt/slideMasters", zip);
  const masterBackgroundGradient = masterBackgroundImage ? undefined : backgroundGradientCss(masterXml, themeColors);

  return {
    data: {
      masterTitleStyle, masterBodyStyle, masterBgColor, masterDecorations, masterStaticTexts, masterImages,
      masterBackgroundImage, masterBackgroundGradient, themeColors, themeFonts,
    },
    geom,
    shapeStyles,
    bodyStyleXml: bodyStyleXml ?? "",
  };
}

// ── Load template ──

export async function loadTemplate(
  pptxBuffer: Buffer | ArrayBuffer | Uint8Array,
): Promise<TemplateData> {
  // Hardened against zip bombs / oversized input (the .pptx is untrusted: "Load
  // Template" or the nested template.pptx in a .scft). See [[zip-safe]].
  const zip = await loadZipSafe(pptxBuffer, { maxInputBytes: ZIP_LIMITS.templatePptx });

  // #977: <a:lnSpc> is honoured only on a template Alledito wrote (dc:creator, which PowerPoint keeps on save).
  const coreXml = zip.file("docProps/core.xml") ? await readEntryString(zip, "docProps/core.xml", ZIP_LIMITS.xmlEntry) : "";
  const ownTemplate = /<dc:creator>SlideCraft<\/dc:creator>/.test(coreXml);

  // ── Masters (#99): the primary now, the others when a layout names them ──
  const parts = await listMasters(zip);
  const primary = await loadMaster(zip, parts[0], ownTemplate);
  const loaded = new Map([[parts[0].no, primary]]);
  const masterOf = async (relsXml: string): Promise<LoadedMaster> => {
    const part = parts.find((p) => p.no === masterNoOf(relsXml));
    if (!part) return primary;
    const m = loaded.get(part.no) ?? await loadMaster(zip, part, ownTemplate);
    loaded.set(part.no, m);
    return m;
  };
  /** #1188: the layout's master in the layout's own colour mapping, or undefined when that maps as the master does. */
  const recolored = new Map<string, LoadedMaster | undefined>();
  const inOwnColors = async (master: LoadedMaster, relsXml: string, xml: string): Promise<LoadedMaster | undefined> => {
    const map = xml.match(/<a:overrideClrMapping\b[^>]*\/>/)?.[0];
    if (!map) return undefined;
    const part = parts.find((p) => p.no === masterNoOf(relsXml)) ?? parts[0];
    const key = `${part.no} ${map}`;
    if (!recolored.has(key)) {
      const m = await loadMaster(zip, part, ownTemplate, map);
      const same = ["bg1", "tx1", "bg2", "tx2"].every((k) => m.data.themeColors[k] === master.data.themeColors[k]);
      recolored.set(key, same ? undefined : m);
    }
    return recolored.get(key);
  };

  // ── Extract layouts ──
  const layouts: LayoutInfo[] = [];

  // Enumerate the slideLayout parts that ACTUALLY exist, sorted by number. Do NOT assume contiguous
  // numbering: some authoring tools (and Claude-generated templates) leave GAPS (e.g. 1-6,8,12-17),
  // and the old "break on the first missing number" loop silently dropped every layout after the
  // first gap (here 7 of 13). `index` must stay the real file number — buildSlideRels references
  // ../slideLayouts/slideLayout${index}.xml.
  const layoutIndices = Object.keys(zip.files)
    .map((p) => p.match(/^ppt\/slideLayouts\/slideLayout(\d+)\.xml$/))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => parseInt(m[1]))
    .sort((a, b) => a - b);
  for (const i of layoutIndices) {
    const file = zip.file(`ppt/slideLayouts/slideLayout${i}.xml`);
    if (!file) continue;

    const raw = await readCappedString(file, ZIP_LIMITS.xmlEntry);
    const relsXml = (await zip.file(`ppt/slideLayouts/_rels/slideLayout${i}.xml.rels`)?.async("string")) ?? "";
    const home = await masterOf(relsXml);
    const own = await inOwnColors(home, relsXml, normalizeNs(raw));
    const master = own ?? home;
    const { masterTitleStyle, masterBodyStyle, themeColors } = master.data;
    const xml = ownTemplate ? repairOwnLayout(raw, master.bodyStyleXml) : raw; // what PowerPoint misreads in templates of 0.6.0 and older
    if (xml !== raw) zip.file(file.name, xml, { createFolders: false }); // the export copies this zip
    const nameMatch = xml.match(/name="([^"]+)"/);
    const name = nameMatch ? readLayoutName(nameMatch[1]) : `Layout${i}`; // #1047
    const placeholders = extractPlaceholders(xml, masterTitleStyle, masterBodyStyle, themeColors, master.geom);
    if (!ownTemplate) for (const p of placeholders) if (p.style.levelSpacing) p.style.levelSpacing = withoutLineSpacing(p.style.levelSpacing);
    if (ownTemplate) for (const p of placeholders) {
      if (/<a:bodyPr\b[^>]*\blIns="0"/.test(p.shapeXml)) p.flush = true;
      const badge = stepBadgeOf(p.name, themeColors);
      if (badge) p.badge = badge;
    }
    const shapes = drawnShapes(withoutHidden(normalizeNs(xml)));
    const decorations = extractDecorations(shapes, themeColors, master.shapeStyles);
    if (ownTemplate) markPanels(decorations, xml);
    const staticTexts = extractStaticTexts(shapes, masterTitleStyle, masterBodyStyle, themeColors, master.geom);
    const background = extractBackground(xml, themeColors);
    const relMap = buildRelMap(relsXml);
    const images = await extractImages(shapes, themeColors, master.shapeStyles, relsXml, "ppt/slideLayouts", zip);
    // A full-bleed brand background can be a PICTURE or GRADIENT fill in <p:bg>, not just a solid color
    // (A1). Both are preview/HTML-only (the exported PPTX inherits <p:bg> natively from the layout).
    const backgroundImage = await backgroundImageSrc(xml, relMap, "ppt/slideLayouts", zip);
    const backgroundGradient = backgroundImage ? undefined : backgroundGradientCss(xml, themeColors);

    layouts.push({ index: i, name, placeholders, decorations, images, staticTexts, background, backgroundImage, backgroundGradient,
      ...(/<p:sldLayout\b[^>]*\bshowMasterSp="(?:0|false)"/.test(xml) ? { hidesMasterShapes: true } : {}),
      ...(home !== primary ? { master: home.data } : {}),
      ...(own ? { recolored: own.data } : {}) });
  }
  nameApart(layouts); // #99: before anything reads a name

  const presentationXml = await readEntryString(zip, "ppt/presentation.xml", ZIP_LIMITS.xmlEntry);
  // F0b (§2 部品0): the real slide size, needed to relativize geometryRole's role thresholds. Stamp it
  // ONLY when the master is NOT canonical 16:9 13.333×7.5 (within tolerance) — canonical templates keep
  // slideSize undefined so geometryRole uses its hardcoded defaults ⇒ byte-identical.
  const sldSz = presentationXml.match(/<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/);
  const slideSize = sldSz ? { w: +sldSz[1] / 914400, h: +sldSz[2] / 914400 } : undefined;
  const nonCanonical = !!slideSize && (Math.abs(slideSize.w - 13.333) > 0.05 || Math.abs(slideSize.h - 7.5) > 0.05);

  // Decide ONCE whether this master follows Alledito's idx-meta convention, and stamp every
  // placeholder so the (template-context-free) placeholderRole can honor it. A bare third-party
  // master opts out → its body-typed idx-10..16 placeholders bind as real content (CX Sample fix).
  const metaIdxConvention = usesMetaIdxConvention(layouts);
  for (const l of layouts)
    for (const p of l.placeholders) {
      p.metaIdxConvention = metaIdxConvention;
      if (nonCanonical) p.slideSize = slideSize; // relativize geometryRole for non-16:9 masters
    }
  // ADR-0025: roles are now final (metaIdxConvention stamped) — run the gated title recovery per
  // layout so a body-typed/mis-authored "Title" placeholder is resolved to the title role. Gated on
  // "no title present", so title-typed (healthy) layouts are untouched.
  // #125 runs alongside it: on a cover (ctrTitle) with no subtitle role, idx 1 IS the subtitle slot —
  // restoring the layout side's agreement with slideIdxRole's content-side convention.
  for (const l of layouts) {
    recoverLayoutTitle(l.placeholders);
    recoverLayoutSubtitle(l.placeholders);
  }

  // F1 (§2 部品1/2): run the relative-attribute scorer ONCE per layout and (a) stamp each placeholder's
  // inferred function (the do-no-harm chrome gate reads it), and (b) recover a MISLABELED TITLE — promote
  // a high-confidence scorer title PLACEHOLDER to the title role when the layout has none. Gates:
  // "no title role" (never steal a real title → healthy templates byte-identical), placeholder source
  // (a baked staticText title has no fillable slot), confidence ≥ 0.7, and a promotable base role
  // (body/other). Complements the name-based recoverLayoutTitle: it catches a body-typed heading whose
  // NAME gives no hint (e.g. a 3-column master's idx-10 heading) but whose GEOMETRY clearly is the title.
  for (const l of layouts) {
    const scored = inferFunction(l, slideSize);
    const fnByIdx = new Map(scored.filter((s) => s.source === "placeholder" && s.idx).map((s) => [s.idx!, s.fn] as const));
    for (const p of l.placeholders) {
      const f = fnByIdx.get(p.idx);
      if (f) p.inferredFunction = f;
    }
    if (!l.placeholders.some((p) => placeholderRole(p) === "title")) {
      const t = scored.find((s) => s.fn === "title" && s.source === "placeholder" && s.confidence >= 0.7);
      const ph = t && l.placeholders.find((p) => p.idx === t.idx);
      if (ph && (placeholderRole(ph) === "body" || placeholderRole(ph) === "other")) ph.resolvedRole = "title";
    }
    const label = headerLabelOf(l.placeholders.filter(isContentBody)); // the roles are final here
    if (label) label.headerLabel = true;
  }
  stampKickerPlaces(layouts, primary.data);
  const presentationRels = await readEntryString(zip, "ppt/_rels/presentation.xml.rels", ZIP_LIMITS.xmlEntry);
  const contentTypes = await readEntryString(zip, "[Content_Types].xml", ZIP_LIMITS.xmlEntry);

  const styleDensity = await readStyleDensity(zip);

  return {
    layouts, zip, presentationXml, presentationRels, contentTypes,
    ...primary.data,
    ...(styleDensity ? { styleDensity } : {}),
    ...(nonCanonical ? { slideSize } : {}),
  };
}

// ── Auto layout selection ──

// Which catalog group kinds a slide.groupKind may fill. Each kind fills only its own family — card never
// lands on a compare/課題対策 layout; that family is reached only by the explicit `<!-- compare -->` (#396).
// statement/quote ride groupKind but are not groups (slide-markers.ts) — they route by ROLE in autoSelectLayout.
export const GROUP_MATCH: Record<Exclude<NonNullable<SlideIR["groupKind"]>, SlideMarkerKind>, Array<"card" | "step" | "kpi" | "compare">> = {
  card: ["card"],
  step: ["step"],
  kpi: ["kpi"],
  compare: ["compare"],
  beforeAfter: ["compare"], // #402: the directed 2-face pair shares the compare layouts (+ arrow/labels overlay)
};

// slideRoleRegions / RolePick / CANONICAL_FALLBACK live in slide-role-regions.ts (#392 段 2, R1) — re-exported.
export { slideRoleRegions, type RolePick } from "./slide-role-regions";

export function autoSelectLayout(
  written: SlideIR,
  slideIndex: number,
  totalSlides: number,
  catalog?: LayoutCatalog,
): string {
  // An explicit layout name is honored only if THIS template actually has it.
  // A deck pinned to ANOTHER template's names (e.g. canonical names loaded onto a
  // different master) degrades like "auto" below instead of crashing the renderer.
  if (written.layout !== "auto" && layoutPinHonored(catalog, written.layout)) return written.layout;
  const slide = withFootNotes(written); // notes under the body go to the source line: they ask for no body box
  const { regions } = slideRoleRegions(slide, slideIndex, totalSlides);
  const images = slideFigures(slide).filter((f) => f.kind === "image").length;
  return pickOnHomeMaster(catalog, { regions, images }, (c) => selectByContent(slide, slideIndex, totalSlides, c)); // #99
}

/** autoSelectLayout for a slide with no (honored) pin: what its content asks of `catalog`. */
function selectByContent(slide: SlideIR, slideIndex: number, totalSlides: number, catalog?: LayoutCatalog): string {
  // #593: a `<!-- statement -->` / `<!-- quote -->` slide routes to a layout of that ROLE (Statement.* /
  // マガジン 02_ステートメント, Quote.* / 07_引用 — no unmarked slide role targets these). Only fires on the
  // marker, so unmarked selection is byte-identical. A template without one degrades (never-silent:
  // deck-diagnostics `marker-layout-missing`): a quote prefers a 2-body CONTENT layout (quote in the body,
  // attribution in the 2nd box, no drop); otherwise both fall through to the normal selection below. #947: a
  // quote never degrades onto a layout whose 2nd box reads before the 1st (Callout.Top above the body): the
  // attribution would come first. With no box after the quote it follows it in the body (placeholder-binding).
  // #970: a quote layout with no box for the quote text (its title box IS the quote) degrades the same way when
  // the slide has a quote text; written as the title (`# 「…」`), the quote does use that layout.
  const marker = slideMarker(slide);
  if (marker) {
    if (!catalog || catalog.length === 0) return CANONICAL_FALLBACK[marker];
    const boxless = (e: LayoutCatalog[number]) => marker === "quote" && e.role === "quote" && hasQuoteText(slide) && !quoteTextHasBox(e);
    const own = pickLayout(catalog.filter((e) => !boxless(e)), marker);
    if (own) return own.name;
    if (marker === "quote") {
      const ordered = catalog.filter((e) => bodiesReadInOrder(e) && !boxless(e));
      if (ordered.length > 0) catalog = ordered;
      const hit = twoBodyContent(catalog);
      if (hit) return hit.name;
    }
  }

  // Group-aware: a `slide.groupKind` slide routes to the matching GROUP layout (card→card, step→step,
  // kpi→kpi, compare→compare), preferring the group-count that fits (exact, then smallest overshoot). Only fires on
  // groupKind — non-grouped selection is byte-identical. Falls through when the template has no such
  // layout (degrades to columns-with-headings via the normal path below).
  if (slide.groupKind && !marker && catalog && catalog.length > 0) {
    const want = GROUP_MATCH[slide.groupKind as keyof typeof GROUP_MATCH];
    const need = columnOrdinals(slide).length;
    const fitting = catalog.filter((e) => e.groupKind && want.includes(e.groupKind) && (e.groupCount ?? 0) >= need);
    // #1109: cards without a picture do not take a photo page (they would be captions under empty frames) while one body box can hold them.
    const oneBody = catalog.some((e) => e.role === "content" && e.bodyCount === 1);
    const cands = fitting.filter((e) => !(oneBody && drawsGroups(slide, []) && e.placeholders.some((p) => p.role === "picture")));
    if (cands.length > 0) return [...cands].sort((a, b) => (a.groupCount! - need) - (b.groupCount! - need))[0].name;
    // #1109: no layout for them → the items are drawn as shapes in one body box (group-draw).
    const plain = catalog.filter((e) => !e.groupKind);
    const one = drawsGroups(slide, plain.filter((e) => e.role === "columns" && (LAYOUT_NAMES as readonly string[]).includes(e.name)).map((e) => e.bodyCount)) ? pickLayout(plain, "content", 1) : undefined;
    if (one?.bodyCount === 1) return (preferFieldVariant(catalog, one, slide, 1, false) ?? one).name;
  }

  // Classify into a semantic role + number of body regions, then resolve a concrete layout. WITH a
  // catalog we pick from what the LOADED template actually offers (template-driven); WITHOUT one we
  // fall back to the canonical layout names (so behavior is unchanged when no template is supplied).
  const { role, regions, fallback, visual } = slideRoleRegions(slide, slideIndex, totalSlides);

  if (catalog && catalog.length > 0) {
    // #836: a GROUP layout (card/step/kpi/compare) whose role reads as plain content/columns (a hand-made
    // name like マガジン 10_画像３連 / 11_プロセス) has per-group text cells, so a non-grouped slide on it
    // crams its body into the 1st cell (1 image + bullets → 10_画像３連, body-box-overflow). Group slides
    // were routed above; exclude these from the content/columns picks — same rule as twoBodyContent
    // (#593). Group layouts with their OWN role (KPI.* / Process.* / Gallery.*) are reached only when the
    // slide asks for that role, so they stay. Never empties the catalog.
    const plain = catalog.filter((e) => !(e.groupKind && (e.role === "content" || e.role === "columns")));
    if (plain.length > 0) catalog = plain;
    // Degrade gracefully if THIS template lacks the ideal role (e.g. no columns):
    // ideal role → content → any layout. Never returns a name not in the template.
    // An image slide prefers a layout with a real picture frame — unless it is arranged inside the body (#855).
    const hasImage = !!slide.image && !slideArrange(slide);
    const table = tableForPick(slide); // the 1st table at its placed ordinal (#444 overflow demotion)
    const picked =
      pickRoleLayout(catalog, role, regions, hasImage, table, visual) ?? // pickLayout(role); chart → columns (#392), visual (#598)
      pickLayout(catalog, "content", regions, hasImage, table) ??
      pickLayout(catalog, "content", undefined, hasImage, table) ??
      // No content role at all — try columns, then rank ANY body-bearing layout by suitability rather
      // than falling to catalog[0] (the first layout by file order). Gated: canonical/healthy templates
      // always expose a content role, so these tiers never fire for them → byte-identical.
      pickLayout(catalog, "columns", regions, hasImage, table) ??
      bestBodyBearing(catalog, regions, hasImage) ??
      catalog[0];
    // #397/#398: a `Takeaway:`/`Source:` row prefers a variant with a slot for it (no row → `picked`).
    const chosen = preferFieldVariant(catalog, picked, slide, regions, hasImage);
    // #1074: a figure that would be unreadable beside the text, on columns that cannot be merged → a 1-body layout. #1111: nor with a box too few.
    if (chosen && slide.columnWidths) return chosen.name; // the author set the columns' widths: they stay columns
    if (chosen) return (oneBodyForStack(slide, chosen, catalog) ?? oneBodyForFigures(slide, chosen, catalog) ?? oneBodyForPlacement(slide, chosen, catalog) ?? chosen).name;
  }
  return fallback;
}

/** #593 quote degrade: the best plain CONTENT layout with ≥ 2 body boxes (e.g. Content.1Body.Single+1Notes).
 *  GROUP layouts (課題と対策 / KPI / プロセス — role content by name, but their boxes are per-group cells) are
 *  excluded: a single-body slide on one reads back without its body. */
function twoBodyContent(catalog: LayoutCatalog): LayoutCatalog[number] | undefined {
  return pickLayout(catalog.filter((e) => !e.groupKind && e.bodyCount >= 2), "content", 2);
}

/**
 * Ranked layout candidates for a slide, for the editor's "Auto → X, also try:" UI. The auto-resolved
 * layout is ALWAYS first (so it matches autoSelectLayout); the rest are the best alternatives —
 * same ROLE first, then closest body-region count, then simpler/usable ones. Computed as-if the slide
 * were Auto, so a pinned slide still gets alternatives. [] when no template is loaded.
 */
export function suggestLayouts(
  slide: SlideIR,
  slideIndex: number,
  totalSlides: number,
  catalog: LayoutCatalog | undefined,
  limit = 4,
): string[] {
  if (!catalog || catalog.length === 0) return [];
  const asAuto = { ...slide, layout: "auto" };
  const chosen = autoSelectLayout(asAuto, slideIndex, totalSlides, catalog);
  const { role, regions, visual } = slideRoleRegions(slide, slideIndex, totalSlides);
  const usableBody = (e: LayoutCatalog[number]) =>
    e.placeholders.some((p) => p.role === "body" && p.charsPerLine > 0 && p.maxLines > 0);
  const hasPictureFrame = (e: LayoutCatalog[number]) => e.placeholders.some((p) => p.role === "picture");
  const hasImage = !!slide.image && !slideArrange(slide); // #855: same as autoSelectLayout
  const fit = (e: LayoutCatalog[number]): number => {
    let s = roleCountMismatch(e, role, regions, visual); // same role first, then region/picture-frame count fit
    s += e.name.match(/\+/g)?.length ?? 0; // prefer the simpler variant
    if (hasImage) {
      if (hasPictureFrame(e)) s -= 50; // an image slide prefers a picture-frame layout
    } else if ((role === "content" || role === "columns") && !usableBody(e)) {
      s += 200; // avoid degenerate/picture bodies for text
    }
    return s;
  };
  const rest = catalog.filter((e) => e.name !== chosen).sort((a, b) => fit(a) - fit(b)).map((e) => e.name);
  return [chosen, ...rest].slice(0, limit);
}

// ── Find layout by name ──

export function findLayout(
  tpl: TemplateData,
  name: string,
): LayoutInfo | undefined {
  return tpl.layouts.find((l) => l.name === name);
}
