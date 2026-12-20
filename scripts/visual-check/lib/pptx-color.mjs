/**
 * pptx-color.mjs — colours for the LOW_CONTRAST rule: theme colour resolution, slide background
 * (slide → layout → master <p:bg>), filled decoration rectangles of layout/master, and WCAG contrast.
 * Anything not a plain solid colour (gradient, picture, bgRef style) resolves to null = "unknown",
 * and the rule stays silent for it (never guess a background).
 */
import { child, findAll, path } from "./xml.mjs";

const CLRMAP_DEFAULT = { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" };

/** Theme colour table {dk1, lt1, accent1, …} → "RRGGBB". */
export function themeColors(themeRoot) {
  const scheme = findAll(themeRoot, "a:clrScheme")[0];
  const out = {};
  for (const c of scheme?.children ?? []) {
    const v = child(c, "a:srgbClr")?.attrs.val ?? child(c, "a:sysClr")?.attrs.lastClr;
    if (v) out[c.name.replace(/^a:/, "")] = v.toUpperCase();
  }
  return out;
}

/** Colour of a node holding a:srgbClr / a:schemeClr (e.g. a:solidFill), or null. */
export function colorOf(node, theme, clrMap = CLRMAP_DEFAULT) {
  if (!node) return null;
  const srgb = child(node, "a:srgbClr");
  if (srgb) return srgb.attrs.val.toUpperCase();
  const sc = child(node, "a:schemeClr");
  if (sc) {
    const key = clrMap[sc.attrs.val] ?? sc.attrs.val;
    return theme[key] ?? null;
  }
  return null;
}

/** Solid background of a sld/sldLayout/sldMaster root element, or undefined when it declares none. */
export function backgroundOf(rootEl, theme) {
  const bg = path(rootEl, "p:cSld", "p:bg");
  if (!bg) return undefined;
  const fill = path(bg, "p:bgPr", "a:solidFill");
  return fill ? colorOf(fill, theme) : null; // gradient / picture / bgRef → unknown
}

/** Solid fill of a shape's spPr ("noFill" → null, absent → undefined). */
export function shapeFill(sp, theme) {
  const spPr = child(sp, "p:spPr");
  if (!spPr) return undefined;
  if (child(spPr, "a:noFill")) return null;
  const f = child(spPr, "a:solidFill");
  return f ? colorOf(f, theme) : undefined;
}

/** First explicit run colour of a txBody (null when the text inherits its colour). */
export function textColor(txBody, theme) {
  for (const r of findAll(txBody, "a:rPr")) {
    const f = child(r, "a:solidFill");
    if (f) return colorOf(f, theme);
  }
  return null;
}

const lin = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (hex) => { const n = parseInt(hex, 16); return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255); };
/** WCAG 2 contrast ratio of two "RRGGBB" colours (1–21). */
export function contrast(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
