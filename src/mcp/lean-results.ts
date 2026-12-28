/**
 * lean-results.ts — ADR-0051: what an AI connection gets back after an edit. Everything a tool returns stays in the
 * conversation and is paid for again on every later turn, so the answer carries what the AI cannot know yet:
 *
 *  - not the Markdown before the edit (it has read it — slide-views.ts refuses an edit of an unread slide on the host);
 *  - the Markdown after it only when it differs from what the AI sent (a kept figure, a normalised line);
 *  - each issue's sentence once (issue-teller.ts, ADR-0053), the rest as a COUNT (`otherIssues`, never silent);
 *  - each next step once, without repeating the issue's sentence, and only a tool that does the work itself.
 *
 * The GUI's connections are programs, not models: they keep the full envelope (server.ts asks `isLean`).
 */
import type { DeckIssue } from "../engine/deck-diagnostics";
import { nextStepHints, type NextStepHint } from "./next-steps";

/** Is a model reading this connection's results? (stdio alone, or an AI of the collab host) */
export const isLean = (host: { solo?: boolean; sharedOnly: boolean }): boolean => !!host.solo || host.sharedOnly;

const LAYOUT_LINE = /^\s*<!--\s*slide:\s*(.+?)\s*-->[ \t]*\n?/;
const bare = (md: string): string => md.replace(/\r\n/g, "\n").replace(LAYOUT_LINE, "").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();

/** Each tool + arguments once. The sentence is dropped: the issue beside it says the same. So is get_slide_fix_request:
 *  the sentence already names the box, how much is too much and what to do; the packet would read the slide again. */
export function leanHints(hints: readonly NextStepHint[]): Omit<NextStepHint, "reason">[] {
  const seen = new Set<string>();
  return hints.flatMap(({ slideIndex, tool, args }) => {
    if (tool === "get_slide_fix_request") return [];
    const key = JSON.stringify([tool, args]);
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ slideIndex, tool, ...(args ? { args } : {}) }];
  });
}

/** The deterministic next steps of a list of issues (S6), in the connection's form. */
export const hinter = (lean: boolean) => (issues: DeckIssue[], recipe?: string) => {
  const hints = nextStepHints(issues, recipe);
  return lean ? leanHints(hints) : hints;
};

/** A mutation's result as an AI needs it, without its issues (issue-teller.ts adds those). `sent`: the Markdown the AI
 *  sent, when the tool takes one. Anything without `diagnostics` (a refusal) passes unchanged. */
export function leanEdit(result: unknown, sent?: string): unknown {
  if (!result || typeof result !== "object" || !Array.isArray((result as { diagnostics?: unknown }).diagnostics)) return result;
  const out: Record<string, unknown> = { ...(result as object) };
  delete out.beforeMd;
  delete out.budget; // the template's, the same after every edit: in the guide and in get_deck_issues
  for (const k of ["afterMd", "insertedMd"]) {
    const md = out[k];
    if (typeof md !== "string" || sent === undefined || bare(md) !== bare(sent)) continue;
    delete out[k];
    const layout = LAYOUT_LINE.exec(md)?.[1];
    if (layout) out.layout = layout; // the one thing the AI may not have written
  }
  return out;
}
