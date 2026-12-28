/** contrast.ts — how well one colour reads on another. No imports, so any module can use it. Pure (R2). */

/** WCAG 2.x contrast ratio of two hex colours. */
export function contrastRatio(a: string, b: string): number {
  const bare = (h: string) => h.replace(/^#/, "");
  const lum = (h: string) => {
    const [r, g, bl] = [0, 2, 4].map((i) => {
      const v = parseInt(h.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(bare(a)), lum(bare(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
