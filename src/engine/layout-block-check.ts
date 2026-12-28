/**
 * layout-block-check.ts — #854 / #1069: a ```layout block's review issues, from the SAME plan its painter draws
 * (planLayoutBlock, layoutBlockFigures; R8) in the SAME region. Contrast needs the template's colours; without them it
 * is skipped. Split out of deck-diagnostics (R1). Pure (R2).
 */
import type { LayoutInfo, ThemeFonts } from "./template-loader";
import type { FigureRegion } from "./visual-placement";
import { diagramFontsFor } from "./diagram-fonts";
import { isLayoutBlock } from "./layout-block-parse";
import { layoutBlockFigures } from "./layout-block-figures";
import { issueRule, layoutBlockBasePt, layoutBlockBox, planLayoutBlock } from "./layout-block-paint";

export interface LayoutBlockIssue { id: ReturnType<typeof issueRule>; message: string }

const BESIDE = "グラフや図と並べて幅が足りないときは、ブロックの中に <diagram>…</diagram> で図を書くと、カードの下などに置けます";

export function layoutBlockIssues(regions: readonly FigureRegion[], layout: LayoutInfo, themeColors?: Record<string, string>, themeFonts?: ThemeFonts, what = "layout ブロック"): LayoutBlockIssue[] {
  const besideFigure = regions.some((r) => r.figure.kind === "diagram" || r.figure.kind === "mermaid");
  return regions.flatMap((r) => {
    if (r.figure.kind !== "code" || !isLayoutBlock(r.figure) || !r.ph) return [];
    const opts = { basePt: layoutBlockBasePt(r.ph), themeColors, pageBg: layout.background ?? themeColors?.bg1, checkContrast: !!themeColors, fonts: themeFonts && diagramFontsFor(themeFonts) };
    const own = planLayoutBlock(r.figure.content, layoutBlockBox(r.ph), opts).issues.map((it) => ({
      id: issueRule(it), message: `${what}: ${it.message}${besideFigure && it.code === "word-break" ? `。${BESIDE}` : ""}`,
    }));
    const small = layoutBlockFigures(r.figure.content, layoutBlockBox(r.ph), opts).issues.map((m) => ({ id: "layout-block-fit" as const, message: `${what}: ${m}` }));
    return [...own, ...small];
  });
}
