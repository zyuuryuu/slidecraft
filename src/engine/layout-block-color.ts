/**
 * layout-block-color.ts — the ```layout block's colour syntax (#854/#856): a theme token or a `color-mix`
 * of tokens. Its own module so the parser and the media parser share it without an import cycle. Pure (R2).
 */

/** A colour as written: a theme token, optionally mixed toward white, black or the page's own background (`color-mix`). */
export interface ColorRef { token: string; mix?: { pct: number; with: string } }

/** `var(--accent1)` or `color-mix(in srgb, var(--accent1) 15%, white)`. Literal colours are refused so a
 *  block can never leave the template's palette. */
export function parseColor(v: string): ColorRef | undefined {
  const tok = (s: string) => s.trim().match(/^var\(--([a-z0-9]+)\)$/i)?.[1]?.toLowerCase();
  const plain = tok(v);
  if (plain) return { token: plain };
  const m = v.trim().match(/^color-mix\(\s*in\s+srgb\s*,\s*(var\(--[a-z0-9]+\))\s+(\d+(?:\.\d+)?)%\s*,\s*([^)]*\)?)\s*\)$/i);
  if (!m) return undefined;
  const base = tok(m[1]);
  const other = m[3].trim().toLowerCase();
  // Only toward white / black: PowerPoint can express those as a theme colour's lumMod/lumOff (ADR-0044
  // D0), but has no "mix of two theme colours" — so that form is refused (reported as unsupported CSS).
  // The template's background (bg1) is the one theme colour allowed: toScheme writes it as a brightness.
  const page = COLOR_ALIAS[tok(other) ?? ""] ?? tok(other);
  const withTok = other === "white" || other === "black" ? other : page === "bg1" ? page : undefined;
  return base && withTok ? { token: base, mix: { pct: Math.min(100, Math.max(0, Number(m[2]))), with: withTok } } : undefined;
}

/** Friendly aliases an LLM tends to write → the OOXML scheme slot. */
export const COLOR_ALIAS: Record<string, string> = { text: "tx1", text2: "tx2", background: "bg1", background2: "bg2", primary: "accent1", secondary: "accent2" };

/** A theme colour reference as PowerPoint stores it: `<a:schemeClr val>` with optional `lumMod`/`lumOff`/`satMod`
 *  (fractions). This is the colour's source of truth (ADR-0044 D0); the preview hex is derived from it. */
export interface SchemeSpec { val: string; lumMod?: number; lumOff?: number; satMod?: number }

/** ColorRef → its PowerPoint reference. `color-mix(X p%, white)` = PowerPoint's "lighter" (lumMod p,
 *  lumOff 1-p); `… black` = "darker" (lumMod p); `… var(--bg1)` = toward the brightness of the background `bg1`, so a
 *  tint is pale on a light template and dark on a dark one (lumOff (1-p) × that brightness), as greyed as the mix is
 *  (satMod; `colors` = the template's, white background when absent). `white` / `black` themselves have no theme slot →
 *  undefined (they stay fixed colours). */
export function toScheme(c: ColorRef, colors: Record<string, string> = {}): SchemeSpec | undefined {
  if (c.token === "white" || c.token === "black") return undefined;
  const val = COLOR_ALIAS[c.token] ?? c.token;
  if (!c.mix) return { val };
  const p = Math.round(c.mix.pct * 1000) / 100000; // OOXML percentages are 1/1000 %
  if (c.mix.with === "black") return { val, lumMod: p };
  const page = c.mix.with === "bg1" ? channels(colors.bg1 ?? "FFFFFF") : [1, 1, 1];
  const spec: SchemeSpec = { val, lumMod: p, lumOff: Math.round((1 - p) * hsl(page).l * 100000) / 100000 };
  if (!colors[val] || page.every((v) => v === 1)) return spec; // toward white the saturation stays (PowerPoint's own "lighter")
  const base = channels(colors[val]);
  const s0 = hsl(base).s, s1 = hsl(base.map((v, i) => v * p + page[i] * (1 - p))).s;
  const satMod = s0 > 0 ? Math.round(Math.min(1, s1 / s0) * 100000) / 100000 : 1;
  return satMod < 1 ? { ...spec, satMod } : spec;
}

const channels = (hex: string): number[] => [0, 2, 4].map((i) => parseInt(hex.replace(/^#/, "").slice(i, i + 2), 16) / 255);
/** HSL saturation and lightness (0..1) of rgb channels (0..1). */
function hsl(ch: readonly number[]): { s: number; l: number } {
  const max = Math.max(...ch), min = Math.min(...ch), l = (max + min) / 2;
  return { l, s: max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1)) };
}

/** PowerPoint's lumMod/lumOff: in HSL, L' = clamp(L*lumMod + lumOff), S' = S*satMod; hue unchanged. */
export function applyLum(hexIn: string, lumMod = 1, lumOff = 0, satMod = 1): string {
  const [r, g, b] = channels(hexIn);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const l0 = (max + min) / 2;
  const s = satMod * hsl([r, g, b]).s;
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4; // sextant 0..6
  const l = Math.min(1, Math.max(0, l0 * lumMod + lumOff));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const ch = (t: number) => {
    t = ((t % 6) + 6) % 6;
    const v = t < 1 ? p + (q - p) * t : t < 3 ? q : t < 4 ? p + (q - p) * (4 - t) : p;
    return Math.round(v * 255).toString(16).padStart(2, "0");
  };
  return (ch(h + 2) + ch(h) + ch(h - 2)).toUpperCase();
}

/** PPTX export only: stands a placeholder hex in for each theme reference while the shapes go through
 *  the shared PptxGenJS writer (which writes only srgbClr or a bare schemeClr), then swaps each
 *  placeholder for `<a:schemeClr>` + lumMod/lumOff — the same pattern as the picture placeholders. In
 *  this mode every themed colour of the block goes through here, so the only other colours left are
 *  white/black (FFFFFF/000000), which the placeholder range never uses. */
export class SchemeRefs {
  private readonly byKey = new Map<string, string>();
  private readonly specs = new Map<string, SchemeSpec>();
  token(spec: SchemeSpec): string {
    const key = `${spec.val}|${spec.lumMod ?? ""}|${spec.lumOff ?? ""}|${spec.satMod ?? ""}`;
    let ph = this.byKey.get(key);
    if (!ph) {
      ph = (0xa1c000 + this.byKey.size).toString(16).toUpperCase();
      this.byKey.set(key, ph);
      this.specs.set(ph, spec);
    }
    return ph;
  }
  apply(xml: string): string {
    return xml.replace(/<a:srgbClr val="([0-9A-F]{6})"(\/>|>([\s\S]*?)<\/a:srgbClr>)/g, (m, ph: string, _t, inner?: string) => {
      const s = this.specs.get(ph);
      if (!s) return m;
      const mods = (s.satMod !== undefined ? `<a:satMod val="${Math.round(s.satMod * 100000)}"/>` : "")
        + (s.lumMod !== undefined ? `<a:lumMod val="${Math.round(s.lumMod * 100000)}"/>` : "")
        + (s.lumOff ? `<a:lumOff val="${Math.round(s.lumOff * 100000)}"/>` : "") + (inner ?? "");
      return mods ? `<a:schemeClr val="${s.val}">${mods}</a:schemeClr>` : `<a:schemeClr val="${s.val}"/>`;
    });
  }
}
