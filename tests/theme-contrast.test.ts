/**
 * theme-contrast.test.ts — the theme colours themselves (src/index.css) are readable: WCAG 2.2 1.4.3 (4.5:1) for every
 * text colour on every ground it is put on, in the three themes (#649). tests/e2e/ux-budget.spec.ts measures real screens;
 * this one names the colour that is wrong, and also covers the screens that spec does not open.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { join, resolve } from "path";

const SRC = resolve(__dirname, "../src");
const css = readFileSync(join(SRC, "index.css"), "utf8");
const THEMES = ["dark", "light", "modern"] as const;

function tokens(theme: string): Record<string, string> {
  const body = css.match(new RegExp(`\\[data-theme="${theme}"\\] \\{([^}]*--void[^}]*)\\}`))?.[1] ?? "";
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
}
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => { const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p); return (hi + 0.05) / (lo + 0.05); };

const TEXT = ["fg", "fg2", "muted", "faint", "dim", "accent-soft", "cyan", "brand-soft", "warn", "danger-soft", "ok"];
const GROUND = ["void", "canvas", "panel", "surface", "field"];
/** --edge is the ground of small buttons and hovered rows: only these are written on it at rest. */
const ON_EDGE = ["fg", "fg2", "muted", "accent-soft"];
/** The text on a filled button, and its fills. */
const FILLS: [string, string[]][] = [["on-accent", ["accent", "accent-hi"]], ["on-fill", ["brand", "danger"]]];

describe.each(THEMES)("theme %s: text is at least 4.5:1", (theme) => {
  const c = { ...tokens("dark"), ...tokens(theme) }; // a theme inherits what it does not set from :root = dark
  const pairs = [
    ...TEXT.flatMap((t) => GROUND.map((g) => [t, g])), ...ON_EDGE.map((t) => [t, "edge"]),
    ...FILLS.flatMap(([t, fills]) => fills.map((f) => [t, f])),
  ];
  it("every pair", () => {
    const low = pairs.map(([t, g]) => [t, g, contrast(c[t], c[g])] as const).filter(([, , r]) => !(r >= 4.5));
    expect(low.map(([t, g, r]) => `${t} on ${g}: ${r.toFixed(2)}`)).toEqual([]);
  });
});

describe("components take their text colour from the theme", () => {
  const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx"));
  /** A note drawn over the slide: its own dark box in every theme. */
  const OWN_BOX = ["components/SlidePreview.tsx"];
  it("no fixed Tailwind colour (text-amber-300 …), which is only readable on a dark ground", () => {
    const fixed = files.filter((f) => !OWN_BOX.includes(f.replaceAll("\\", "/")))
      .flatMap((f) => [...readFileSync(join(SRC, f), "utf8").matchAll(/\btext-[a-z]+-\d{2,3}\b/g)].map((m) => `${f}: ${m[0]}`));
    expect(fixed).toEqual([]);
  });
});
