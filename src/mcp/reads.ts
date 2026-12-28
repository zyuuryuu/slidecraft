/**
 * reads.ts — richer per-slide READ for the upstream AI (Theme 3, S5). get_slide bundles, in ONE call,
 * everything the AI needs to PLAN a single slide's edit: the resolved layout (which needs
 * autoSelectLayout and can't be reconstructed from bare Markdown), whether/what figure it holds, how
 * many bullets, this template's body budget + whether the slide overflows it, this slide's diagnostics,
 * and the round-trip Markdown. Pure composition of already-computed values (no schema change); split
 * out of session.ts to keep it under the 400-line cap (R1). get_slide_markdown stays the bare-Markdown
 * channel; get_slide is the STRUCTURED sibling. See docs/design/mcp-brushup.md §C.
 */
import type { Session } from "./session";
import * as S from "./session";
import { autoSelectLayout } from "../engine/template-loader";
import { serializeParagraphs } from "../engine/md-serializer-shared";
import { boxFit, contentBodyBox, predictSplit, soleBodyPlaceholder } from "../engine/distill";
import { materializeDerivedSlides } from "../engine/deck-sections";
import { GuardError } from "./guard-errors";
import { layoutDetail } from "./layout-summary";

/** One layout with its placeholders and boxes (the list itself is session.getCatalog, one line per layout). */
export function getLayout(s: Session, name: string) {
  const { entries } = S.entriesAndBudget(s);
  const e = entries.find((x) => x.name === name);
  if (!e) throw new GuardError(`このテンプレートに無いレイアウトです: ${name}（get_template_capabilities の entries の name で指定）`, "invalid-argument");
  return layoutDetail(e);
}

export function getSlide(s: Session, i: number) {
  const deck = S.getDeck(s); // never-silent if no project open
  if (!Number.isInteger(i) || i < 0 || i >= deck.slides.length) {
    throw new GuardError(`スライド番号が範囲外です（0..${deck.slides.length - 1}）: ${i}`, "index-out-of-range");
  }
  const slide = deck.slides[i];
  const { entries: catalog, budget } = S.entriesAndBudget(s);
  // ALWAYS route through autoSelectLayout so resolvedLayout equals what actually RENDERS: a pinned name
  // absent from THIS template (alien deck) degrades to role-based re-resolution, and autoSelectLayout
  // returns a valid pinned name unchanged — so non-alien decks are byte-identical, only phantoms change.
  // #870: a chapter page is drawn on the layout that also lists the chapters — read the slide export draws.
  const resolvedLayout = autoSelectLayout(materializeDerivedSlides(deck, catalog).slides[i], i, deck.slides.length, catalog);
  const figureKind = slide.diagram ? "diagram" : slide.mermaidBlock ? "mermaid" : slide.table ? "table" : slide.code ? "code" : null;
  const issues = S.getDiagnostics(s).issues.filter((iss) => iss.slideIndex === i);
  // overBudget = this slide's TEXT body overflows the template capacity (the 'split' lever). Scoped to
  // text slides: diagnoseDeck does not diagnose overflow on a VISUAL slide (diagram/table/mermaid), so a
  // figure+notes slide's body overflow is not reflected here (matches get_deck_issues' scope).
  const overBudget = issues.some((iss) => iss.levers.includes("split"));
  const bulletCount = slide.placeholders.flatMap((p) => p.paragraphs).filter((par) => par.bullet).length;
  // #149: capacity/predictedSplit dry-run — both call distill.ts's OWN functions (contentBodyBox /
  // soleBodyPlaceholder / boxFit / splitSlideToFit via predictSplit), never re-derive the
  // fit decision here, so a prediction can't drift from what split_overflowing_slides actually does
  // (R8). null/undefined for a figure/multi-body slide (no single measurable text body), matching
  // overBudget's own scope.
  const box = contentBodyBox(catalog);
  const body = box ? soleBodyPlaceholder(slide) : undefined;
  const fit = box && body ? boxFit(body.paragraphs, box) : undefined;
  const capacity = fit ? { usedLines: Math.ceil(fit.lines), maxLines: Math.floor(fit.maxLines) } : null;
  const predictedSplit = box ? predictSplit(slide, box) : undefined;
  return {
    index: i,
    resolvedLayout,
    groupKind: slide.groupKind,
    hasFigure: figureKind !== null,
    figureKind, // 'diagram' | 'mermaid' | 'table' | 'code' | null
    bulletCount,
    budget, // this template's body capacity (maxBullets/charsPerBullet) or null
    overBudget,
    capacity, // { usedLines, maxLines } for this slide's text body, or null (no measurable body) — 残容量% = usedLines/maxLines
    predictedSplit, // { chunks, boundaries } split_overflowing_slides WOULD produce, or undefined (fits / not splittable)
    issues, // this slide's diagnostics only (levers → which fix tool)
    notes: slide.notes?.length ? serializeParagraphs(slide.notes) : null, // speaker notes (#150), plain Markdown text
    sectionBreak: slide.sectionBreak ?? false, // <!-- section --> chapter cover declaration (#151)
    derived: slide.derived ?? null, // "toc" = derived slide (content re-derived; markdown is the marker only)
    markdown: S.getSlideMarkdown(s, i), // round-trip Markdown (auto layout resolved)
  };
}
