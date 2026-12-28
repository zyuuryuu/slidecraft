/**
 * pptx-text-size.ts — the font sizes written to the PPTX for one drawn text (split from pptx-writer.ts, R1).
 */
import { MIN_TEXT_PT, PX_PER_PT, shrinkScale, wrapToWidth, type TextOpts, type TextRun } from "./draw-target";

/**
 * #228 (R7): PowerPoint does NOT apply fit:"shrink" until the text is next edited — PptxGenJS writes a bare
 * <a:normAutofit/> — so an overflowing label rendered full-size and wrapped while the SVG preview had already
 * shrunk it. Bake the preview's EXACT shrink into the run sizes (shared shrinkScale, same px rounding, wrap-aware
 * so wrapped blocks measure their widest line). scale == 1 (fitting text) keeps its size; the normAutofit stays as
 * belt-and-suspenders. #1141: no size goes below the 1pt the file format allows.
 */
export function bakedTextSizes(lines: TextRun[], boxW: number, opts: TextOpts): TextRun[] {
  let scale = 1;
  if (opts.shrink) {
    const maxWPx = boxW * 96 - 2; // the preview's available width: box minus its 1px side pads
    const vlines = lines.flatMap((r) => {
      const fsPx = Math.round(r.fontSize * PX_PER_PT * 10) / 10; // SvgDrawTarget's rounding
      return (opts.wrap ? wrapToWidth(r.text, maxWPx, fsPx) : [r.text])
        .filter((p) => p !== "")
        .map((p) => ({ text: p, fs: fsPx }));
    });
    scale = shrinkScale(vlines, maxWPx);
  }
  return lines.map((r) => {
    const fontSize = scale < 1 ? Math.round(r.fontSize * scale * 100) / 100 : r.fontSize;
    return { ...r, fontSize: Math.max(fontSize, MIN_TEXT_PT) };
  });
}
