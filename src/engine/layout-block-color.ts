/**
 * layout-block-color.ts — the ```layout block's colour syntax (#854/#856): a theme token or a `color-mix`
 * of tokens. Its own module so the parser and the media parser share it without an import cycle. Pure (R2).
 */

/** A colour as written: a theme token, optionally mixed toward white/black/another token (`color-mix`). */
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
  const withTok = other === "white" || other === "black" ? other : tok(other);
  return base && withTok ? { token: base, mix: { pct: Math.min(100, Math.max(0, Number(m[2]))), with: withTok } } : undefined;
}
