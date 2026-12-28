/**
 * slide-diagrams.ts — #1069: the diagrams of a slide that stand inside a ```layout block (`<diagram>`), for the checks
 * that read a figure's source and not its place. Pure (R2).
 */
import type { SlideIR } from "./slide-schema";
import { slideFigures } from "./slide-figures";
import { isLayoutBlock, layoutBlockDiagrams } from "./layout-block-parse";

/** The YAML of each `<diagram>` in the slide's ```layout blocks, in order. */
export function slideBlockDiagrams(slide: SlideIR): string[] {
  return slideFigures(slide).flatMap((f) => (f.kind === "code" && isLayoutBlock(f) ? layoutBlockDiagrams(f.content) : []));
}
