/**
 * lean-results.ts — ADR-0051: what an AI connection gets back after an edit. Everything a tool returns stays in the
 * conversation and is paid for again on every later turn, so the answer carries what the AI cannot know yet:
 *
 *  - not the Markdown before the edit (it has read it — slide-views.ts refuses an edit of an unread slide on the host);
 *  - the Markdown after it only when it differs from what the AI sent (a kept figure, a normalised line);
 *  - the issues of the slides it touched and the issues the edit brought, the rest as a COUNT (`otherIssues`, never silent);
 *  - each next step once, without repeating the issue's sentence.
 *
 * The GUI's connections are programs, not models: they keep the full envelope (server.ts asks `isLean`).
 */
import type { DeckIssue } from "../engine/deck-diagnostics";
import type { Session } from "./session";
import { nextStepHints, type NextStepHint } from "./next-steps";

/** Is a model reading this connection's results? (stdio alone, or an AI of the collab host) */
export const isLean = (host: { solo?: boolean; sharedOnly: boolean }): boolean => !!host.solo || host.sharedOnly;

const LAYOUT_LINE = /^\s*<!--\s*slide:\s*(.+?)\s*-->[ \t]*\n?/;
const bare = (md: string): string => md.replace(/\r\n/g, "\n").replace(LAYOUT_LINE, "").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();

/** An issue without its position: a slide that only moved brings no new issue. */
const keyOf = (i: DeckIssue): string => JSON.stringify([i.id, i.level, i.title, i.message]);

/** The issues of `touched` plus those that were not there before; the rest as a count. `touched` undefined = the edit
 *  reached the whole deck → all of them. */
export function changedIssues(now: readonly DeckIssue[], before: readonly DeckIssue[], touched: readonly number[] | undefined): { diagnostics: DeckIssue[]; otherIssues?: number } {
  if (!touched) return { diagnostics: [...now] };
  const known = new Map<string, number>();
  for (const i of before) known.set(keyOf(i), (known.get(keyOf(i)) ?? 0) + 1);
  const diagnostics = now.filter((i) => {
    const left = known.get(keyOf(i)) ?? 0;
    if (left > 0) known.set(keyOf(i), left - 1);
    return left === 0 || touched.includes(i.slideIndex);
  });
  const otherIssues = now.length - diagnostics.length;
  return { diagnostics, ...(otherIssues ? { otherIssues } : {}) };
}

/** Each tool + arguments once. The sentence is dropped: the issue beside it says the same. */
export function leanHints(hints: readonly NextStepHint[]): Omit<NextStepHint, "reason">[] {
  const seen = new Set<string>();
  return hints.flatMap(({ slideIndex, tool, args }) => {
    const key = JSON.stringify([tool, args]);
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ slideIndex, tool, ...(args ? { args } : {}) }];
  });
}

/** The deterministic next steps of a result (S6): `hintsOf` a list of issues, `withHints` onto any result that carries a
 *  post-edit `diagnostics` array. */
export function hinter(lean: boolean) {
  const hintsOf = (issues: DeckIssue[], recipe?: string) => {
    const hints = nextStepHints(issues, recipe);
    return lean ? leanHints(hints) : hints;
  };
  const withHints = (v: unknown): unknown => {
    const r = v as { diagnostics?: unknown };
    return v && typeof v === "object" && Array.isArray(r.diagnostics) ? { ...(v as object), hints: hintsOf(r.diagnostics as DeckIssue[]) } : v;
  };
  return { hintsOf, withHints };
}

interface Seen { deck: unknown; template: unknown; notices: unknown; rules: string; issues: readonly DeckIssue[] }

/** The issues a deck had before the edit, without diagnosing the deck twice per edit: the answer to one edit IS the
 *  "before" of the next. A deck, template and notice list are replaced, never changed in place, so the same
 *  references (and the same rules switched off) mean the same issues; anything else is diagnosed afresh. */
export function issueMemory(diagnose: (s: Session) => readonly DeckIssue[]) {
  const seen = new WeakMap<Session, Seen>();
  const rulesOf = (s: Session): string => [...s.disabledReviewRules].sort().join();
  return {
    before(s: Session): readonly DeckIssue[] {
      const m = seen.get(s);
      const same = m && m.deck === s.deck && m.template === s.template && m.notices === s.parseNotices && m.rules === rulesOf(s);
      return same ? m.issues : diagnose(s);
    },
    after<T>(s: Session, result: T): T {
      const issues = (result as { diagnostics?: unknown } | null | undefined)?.diagnostics;
      if (Array.isArray(issues)) seen.set(s, { deck: s.deck, template: s.template, notices: s.parseNotices, rules: rulesOf(s), issues: issues as DeckIssue[] });
      return result;
    },
  };
}

interface Edit {
  /** the Markdown the AI sent, when the tool takes one */
  sent?: string;
  before: readonly DeckIssue[];
  touched: readonly number[] | undefined;
}

/** A mutation's result as an AI needs it. Anything without `diagnostics` (a refusal) passes unchanged. */
export function leanEdit(result: unknown, { sent, before, touched }: Edit): unknown {
  if (!result || typeof result !== "object" || !Array.isArray((result as { diagnostics?: unknown }).diagnostics)) return result;
  const { diagnostics, ...rest } = result as Record<string, unknown> & { diagnostics: DeckIssue[] };
  const out: Record<string, unknown> = rest;
  delete out.beforeMd;
  for (const k of ["afterMd", "insertedMd"]) {
    const md = out[k];
    if (typeof md !== "string" || sent === undefined || bare(md) !== bare(sent)) continue;
    delete out[k];
    const layout = LAYOUT_LINE.exec(md)?.[1];
    if (layout) out.layout = layout; // the one thing the AI may not have written
  }
  return { ...out, ...changedIssues(diagnostics, before, touched) };
}
