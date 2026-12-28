/**
 * next-steps.ts — turn deck diagnostics into DETERMINISTIC "next-step" hints for the upstream AI
 * (Theme 3, S6). A hint maps a diagnosed issue to the ONE tool that fixes it — but only via a pure
 * issue→lever→tool table (no model, no ranking): same deck → same hints. It lives in src/mcp (not
 * src/engine) because it references MCP TOOL NAMES; keeping those out of the engine preserves purity
 * (R2). The deterministic-lever fix (key-value → table) gets a concrete tool + args; the
 * AI-authoring levers (overflow / condense / add-a-title) point at get_slide_fix_request, which packages the
 * constraints for the agent to fulfil AS the model. See docs/design/mcp-brushup.md §E.
 */
import type { DeckIssue } from "../engine/deck-diagnostics";

export interface NextStepHint {
  slideIndex: number;
  tool: "convert_bullets_to_table" | "get_slide_fix_request" | "adjust_template" | "augment_template";
  reason: string;
  args?: { index: number } | { recipe: string };
}

/** Pure diagnostics → hints. Precedence per issue: overflow (split lever) → get_slide_fix_request(index), once per slide
 *  (whether to shorten, rearrange or split is the AI's choice, so no hint names split_overflowing_slides); content that a synthesized layout would hold (augment) → augment_template (once); key-value (visualize lever, no split) → convert_bullets_to_table(index);
 *  text too long for its box / missing-title (condense / title) → get_slide_fix_request(index). */
export function nextStepHints(issues: DeckIssue[], scaleRecipe?: string): NextStepHint[] {
  const hints: NextStepHint[] = [];
  const fixRequest = (iss: DeckIssue) => {
    if (hints.some((h) => h.tool === "get_slide_fix_request" && h.slideIndex === iss.slideIndex)) return; // one packet covers the slide
    hints.push({ slideIndex: iss.slideIndex, tool: "get_slide_fix_request", reason: iss.message, args: { index: iss.slideIndex } });
  };
  for (const iss of issues) {
    // #570 段 3: the body-scale suggestion (template-tools.withOverflowScaleHint) → adjust_template with its
    // ABSOLUTE recipe (the doc's previous body factor × the suggested one — adjust_template rebuilds from the source).
    if (iss.id === "overflow-scale-hint") {
      if (scaleRecipe) hints.push({ slideIndex: iss.slideIndex, tool: "adjust_template", reason: iss.message, args: { recipe: scaleRecipe } });
    } else if (iss.levers.includes("augment")) { // #972: a template-wide lever, emitted once
      if (!hints.some((h) => h.tool === "augment_template")) hints.push({ slideIndex: iss.slideIndex, tool: "augment_template", reason: iss.message });
    } else if (iss.levers.includes("split")) {
      fixRequest(iss);
    } else if (iss.levers.includes("visualize")) {
      hints.push({ slideIndex: iss.slideIndex, tool: "convert_bullets_to_table", reason: iss.message, args: { index: iss.slideIndex } });
    } else if (iss.levers.includes("condense") || iss.levers.includes("title")) {
      fixRequest(iss);
    }
  }
  return hints;
}
