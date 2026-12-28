/**
 * layout-block-check.ts — #854 / #1069: a ```layout block's review issues, from the SAME plan its painter draws
 * (planLayoutBlock, layoutBlockFigures; R8) in the SAME region. Contrast needs the template's colours; without them it
 * is skipped. Split out of deck-diagnostics (R1). Pure (R2).
 */
import type { LayoutInfo, ThemeFonts } from "./template-loader";
import type { FigureRegion } from "./visual-placement";
import { diagramFontsFor } from "./diagram-fonts";
import { isLayoutBlock, type LIssue } from "./layout-block-parse";
import { layoutBlockFigures } from "./layout-block-figures";
import { issueRule, layoutBlockBasePt, layoutBlockBox, planLayoutBlock } from "./layout-block-paint";

export interface LayoutBlockIssue { id: ReturnType<typeof issueRule>; message: string }

/** One fault on many texts (a colour, a size) is one thing to fix: the first is told in full, the others by their text. */
function mergeSame(issues: readonly LIssue[]): LIssue[] {
  const out = new Map<string, { first: LIssue; others: Set<string> }>();
  issues.forEach((it, k) => {
    const key = it.at === undefined ? `${k}` : `${it.code} ${it.weak} ${it.message.replace(it.at, "").replace(/[\d.]+/g, "")}`;
    const seen = out.get(key);
    if (!seen) out.set(key, { first: it, others: new Set() });
    else if (it.at !== seen.first.at) seen.others.add(it.at!);
  });
  return [...out.values()].map(({ first, others }) => {
    if (others.size === 0) return first;
    const shown = [...others].slice(0, 3).map((t) => `「${t}」`).join("");
    return { ...first, message: `${first.message}（ほか ${others.size} か所: ${shown}${others.size > 3 ? "…" : ""}）` };
  });
}

const BESIDE = "グラフや図と並べて幅が足りないときは、ブロックの中に <diagram>…</diagram> で図を書くと、カードの下などに置けます";

export function layoutBlockIssues(regions: readonly FigureRegion[], layout: LayoutInfo, themeColors?: Record<string, string>, themeFonts?: ThemeFonts, what = "layout ブロック"): LayoutBlockIssue[] {
  const besideFigure = regions.some((r) => r.figure.kind === "diagram" || r.figure.kind === "mermaid");
  return regions.flatMap((r) => {
    if (r.figure.kind !== "code" || !isLayoutBlock(r.figure) || !r.ph) return [];
    const opts = { basePt: layoutBlockBasePt(r.ph), themeColors, pageBg: layout.background ?? themeColors?.bg1, checkContrast: !!themeColors, fonts: themeFonts && diagramFontsFor(themeFonts) };
    const own = mergeSame(planLayoutBlock(r.figure.content, layoutBlockBox(r.ph), opts).issues).map((it) => ({
      id: issueRule(it), message: `${what}: ${it.message}${besideFigure && it.code === "word-break" ? `。${BESIDE}` : ""}`,
    }));
    const figures = layoutBlockFigures(r.figure.content, layoutBlockBox(r.ph), opts);
    const said = (id: "layout-block-fit" | "layout-block-tight") => (m: string) => ({ id, message: `${what}: ${m}` });
    return [...own, ...figures.issues.map(said("layout-block-fit")), ...figures.small.map(said("layout-block-tight"))];
  });
}
