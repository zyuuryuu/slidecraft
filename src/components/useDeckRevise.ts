/**
 * useDeckRevise — the "整形" cluster of deck behaviour, split out of
 * useDeckController to keep that file within the 400-line rule (R1) and to give
 * the harness-directed loop (ROADMAP "①③の交点") its own home as it grows.
 *
 * Owns: the non-destructive review (diagnostics + budget), deterministic manuscript
 * structuring, and the deterministic per-issue fix (visualize → table). AI-backed
 * fixes live in the Edit AI dock (AiPanel) with a before→after diff + 採用/却下 —
 * never applied blind. Every Markdown edit here goes through setMdText so the
 * editor's own history makes it undoable; a silent re-parse refreshes the deck.
 */

import { useCallback, useMemo } from "react";
import { contentBodyBox } from "../engine/distill";
import { diagnoseDeck, type DeckIssue } from "../engine/deck-diagnostics";
import { visualizeKeyValueMd } from "../engine/slide-rewrite";
import { dividesByHeading, structureManuscript } from "../engine/manuscript";
import { refineDeck } from "../engine/refine";
import { parseMd } from "../engine/md-parser";
import { deckMarkdown, serializeTpl } from "./deck-markdown";
import type { DeckIR } from "../engine/slide-schema";
import type { LayoutCatalog } from "../engine/template-catalog";
import type { TemplateData } from "../engine/template-loader";
import type { HistoryMode } from "./useHistoryState";

interface ReviseDeps {
  mdText: string;
  setMdText: (s: string) => void;
  parseMdText: (text: string, mode?: HistoryMode | "reset") => void;
  deck: DeckIR | null;
  catalog: LayoutCatalog | undefined;
  /** Feeds the deck-level readout the binding authority (ADR-0030 stage B, #155). */
  templateData: TemplateData | null;
  activeSlide: number;
  /** Opens the manuscript window on the current deck (キャンセル there brings the deck back). */
  openDraft: () => void;
}

/**
 * #419: the GUI's DISPLAY diagnostics — the panel readout only. Passing the template's raw layouts
 * surfaces the binding family (unbound-content / visual-shadowed / section-footer, ADR-0030 stage A)
 * that the MCP path (get_deck_issues) already showed; without it the GUI dropped unbound content with
 * no warning (never-silent gap). refineDeck's convergence stays diagnoseDeck(deck, catalog), untouched
 * (refine.ts). Pure, so tests drive it directly (repo style: no renderHook).
 */
export function reviseDiagnostics(deck: DeckIR | null, catalog: LayoutCatalog | undefined, templateData: TemplateData | null): DeckIssue[] {
  return deck && catalog ? diagnoseDeck(deck, catalog, templateData?.layouts, templateData?.themeColors, templateData?.themeFonts, templateData ?? undefined) : [];
}

/**
 * Which review bar shows which issue. The manuscript window is about structure: what does not fit, and key-value lists
 * that can become a table. The edit screen shows everything, overflow included — no slide is split automatically, so a
 * slide that does not fit stays that way until someone edits it.
 */
export function issuesByPhase(diagnostics: DeckIssue[]): { edit: DeckIssue[]; init: DeckIssue[] } {
  return { edit: diagnostics, init: diagnostics.filter((d) => d.levers.includes("split") || d.levers.includes("visualize")) };
}

/**
 * "原稿を整形" as a pure step: raw prose → slides by heading, key-value lists → tables. No AI. It never splits a slide
 * whose text does not fit; the review bar reports that one. Returns the new manuscript (`mdText` when nothing changed).
 */
export async function tidyManuscript(mdText: string, catalog: LayoutCatalog | undefined, templateData: TemplateData | null): Promise<string> {
  const structured = structureManuscript(mdText);
  const base = structured && structured !== mdText.trim() ? structured : mdText;
  if (!catalog) return base;
  // tpl feeds ONLY the serialize side (change-log md + this readout) — refineDeck's convergence
  // stays diagnoseDeck(deck, catalog), untouched (see refine.ts).
  const { deck } = await refineDeck(parseMd(base, catalog), catalog, { level: 2, tpl: serializeTpl(catalog, templateData) });
  return deckMarkdown(deck, catalog, templateData);
}

/**
 * Whether the review bar offers 「原稿を整形」 beside "does not fit": the whole manuscript is on one slide (no `---`) and
 * its headings can divide it. A deck that is already several slides is left to its author.
 */
export function offersTidy(deck: DeckIR | null, catalog: LayoutCatalog | undefined, templateData: TemplateData | null): boolean {
  return deck?.slides.length === 1 && dividesByHeading(deckMarkdown(deck, catalog, templateData));
}

export function useDeckRevise({ mdText, setMdText, parseMdText, deck, catalog, templateData, activeSlide, openDraft }: ReviseDeps) {
  // Non-destructive deck review (overflow / long bullets / key-value / missing title / unbound — #419).
  const diagnostics = useMemo(() => reviseDiagnostics(deck, catalog, templateData), [deck, catalog, templateData]);
  // The template's content-body capacity → the budget half of the slide-fix contract.
  const contentBox = useMemo(() => (catalog ? contentBodyBox(catalog) : undefined), [catalog]);
  // Issues for the slide currently being edited → "AIで整える" in the Edit AI dock.
  const activeSlideIssues = useMemo(
    () => diagnostics.filter((d) => d.slideIndex === activeSlide),
    [diagnostics, activeSlide],
  );

  // ── Markdown-span primitive (rewrite one slide's source range in mdText) ──
  const replaceSlideSpan = useCallback(
    (slideIndex: number, newMd: string) => {
      const slide = deck?.slides[slideIndex];
      if (!slide?.sourceLineStart || !slide.sourceLineEnd) return; // no source span (e.g. a slide added in the editor)
      const lines = mdText.split("\n");
      const start = slide.sourceLineStart - 1;
      const end = slide.sourceLineEnd - 1;
      const next = [...lines.slice(0, start), ...newMd.split("\n"), ...lines.slice(end + 1)].join("\n");
      setMdText(next); // editor records this as one undoable step (Import undo)
      parseMdText(next, "silent");
    },
    [deck, mdText, setMdText, parseMdText],
  );

  // ── "原稿を整形" — the ONE deterministic tidy button (Draft phase; see tidyManuscript). Writes back to mdText as
  // one undoable step; the live preview is the before→after.
  const handleStructureManuscript = useCallback(async () => {
    const result = await tidyManuscript(mdText, catalog, templateData);
    if (result.trim() && result.trim() !== mdText.trim()) {
      setMdText(result); // editor records this as one undoable step
      parseMdText(result, "silent");
    }
  }, [mdText, catalog, templateData, setMdText, parseMdText]);

  // The same from the edit screen: the manuscript window opens with the divided manuscript, to be confirmed or cancelled.
  const handleTidyFromEdit = useCallback(async () => {
    if (!deck) return;
    const result = await tidyManuscript(deckMarkdown(deck, catalog, templateData), catalog, templateData);
    openDraft();
    setMdText(result);
    parseMdText(result, "silent");
  }, [deck, catalog, templateData, openDraft, setMdText, parseMdText]);
  const canTidy = useMemo(() => offersTidy(deck, catalog, templateData), [deck, catalog, templateData]);

  // ── Fix ONE diagnostic, mechanically (deterministic lever: visualize → table) ──
  const handleFixIssue = useCallback(
    (issue: DeckIssue) => {
      if (!issue.levers.includes("visualize")) return; // deterministic lever only
      const slide = deck?.slides[issue.slideIndex];
      if (!slide?.sourceLineStart || !slide.sourceLineEnd) return;
      const md = mdText.split("\n").slice(slide.sourceLineStart - 1, slide.sourceLineEnd).join("\n");
      const fixed = visualizeKeyValueMd(md);
      if (fixed) replaceSlideSpan(issue.slideIndex, fixed);
    },
    [deck, mdText, replaceSlideSpan],
  );

  return { diagnostics, contentBox, activeSlideIssues, handleStructureManuscript, handleTidyFromEdit, canTidy, handleFixIssue };
}
