/**
 * session.ts — the headless SlideCraft engine session that `slidecraft serve` (the stdio
 * MCP server) drives. ONE active project per session; pure engine in / out — NO LLM, NO
 * DOM, NO Tauri. The upstream agent IS the model, so these handlers are the DETERMINISTIC
 * halves (open / diagnose / apply / distill / visualize / validate / save / export). The
 * agent reads deck + diagnostics, supplies content, and applies it through here.
 *
 * Pure logic: imports only src/engine/* (never src/ipc or src/components), so it runs in
 * plain Node and stays out of the Vite/R5 golden surface.
 */
import { DeckIRSchema, type DeckIR } from "../engine/slide-schema";
import { invalidDiagrams } from "../engine/diagram-node-shrink";
import { type TemplateData, loadTemplate } from "../engine/template-loader";
import { readoutLayout } from "../engine/readout-layout";
import { augmentCapabilityNote } from "../engine/layout-augment-plan";
import { buildCatalog, deckCapabilities, assessTemplateHealth, type LayoutCatalog } from "../engine/template-catalog";
import { openProject, bundleProject } from "../engine/project-io";
import { parseMdReport } from "../engine/md-parser";
import { serializeMd } from "../engine/md-serializer";
import { maxBullets, distillDeckReport, contentBodyBox, buildIndexMap } from "../engine/distill";
import { diagnoseDeck, parseNoticesToIssues, splitInfoIssues, type DeckIssue, type ReviewRuleId } from "../engine/deck-diagnostics";
import { densityIssues } from "../engine/density-hint"; // #596: get_deck_issues reads the template's density targets (template.styleDensity)
import { withoutDisabledRules as rulesOn, disabledRuleIds } from "../engine/review-rule-toggle";
import type { ParseNotice, SlideParseNotice } from "../engine/parse-notice";
import { visualizeKeyValueMd } from "../engine/slide-rewrite";
import { mermaidToDiagramSpec, type DiagramFormat } from "../engine/mermaid-to-diagram";
import { figureSourceToYaml, placeFigureYaml, resolvedBodyCount, carryOmittedBlocks, editedDiagramError, figureTargetError } from "../engine/apply-slide-edit";
import { buildSlideFix, slideFixRequest } from "../engine/slide-fix";
import { parseDesignIntent, applyDesignIntentReport } from "../engine/design-intent";
import { generatePptx } from "../engine/placeholder-filler";
import type { ChartsMode } from "../engine/pptx-native-chart";
import { GuardError } from "./guard-errors";
import { LAYOUT_LEGEND, summarizeLayouts } from "./layout-summary";

export interface Session {
  root: string | null; // an allow-listed dir for file ops, or null = --no-fs (base64 only)
  deck: DeckIR | null;
  template: TemplateData | null;
  catalog: LayoutCatalog | undefined;
  meta: { templateName: string; savedAt?: string };
  dirty: boolean;
  // #148: fallbacks only the PARSER could see (e.g. a dropped 2nd table) — deck-diagnostics can't
  // reconstruct these from s.deck alone, so they're captured at parse time and merged into every
  // later diagnostics read (getDiagnostics / fitTail) until the affected slide is re-parsed.
  parseNotices: SlideParseNotice[];
  disabledReviewRules: Set<ReviewRuleId>; // #247: off にしたレビュー規則（MCP set_review_rules・deck には保存しない）
}

export function createSession(root: string | null = null): Session {
  return { root, deck: null, template: null, catalog: undefined, meta: { templateName: "" }, dirty: false, parseNotices: [], disabledReviewRules: new Set() };
}

interface Loaded {
  deck: DeckIR;
  template: TemplateData;
  catalog: LayoutCatalog;
}
// Exported for slide-raster (#109) so its guards share the EXACT codes/messages of every other
// tool (R8: one "not opened"/"out of range" meaning, not a re-implementation).
export function requireLoaded(s: Session): Loaded {
  if (!s.deck || !s.template || !s.catalog) {
    throw new GuardError("プロジェクトが開かれていません（先に open_project を呼んでください）。", "project-not-opened");
  }
  return { deck: s.deck, template: s.template, catalog: s.catalog };
}

export function assertIndex(deck: DeckIR, i: number): void {
  if (!Number.isInteger(i) || i < 0 || i >= deck.slides.length) {
    throw new GuardError(`スライド番号が範囲外です（0..${deck.slides.length - 1}）: ${i}`, "index-out-of-range");
  }
}

/** One slide → round-trippable Markdown, with 'auto' RESOLVED first so a lone slide isn't
 *  re-pinned to Title by autoSelectLayout's first-slide rule. ADR-0030 stage B: `layouts` hands the
 *  serializer the binding authority (slideBindingPlan) so the readout can't diverge from export. */
export function slideToMarkdown(deck: DeckIR, i: number, catalog: LayoutCatalog | undefined, layouts?: TemplateData["layouts"]): string {
  const sl = deck.slides[i];
  // Unconditional (#435): a pin this template has is returned as-is; one it lacks degrades exactly as export does.
  const resolved = readoutLayout(sl, i, deck.slides.length, catalog); // #1020: an unpinned chapter page stays auto
  const tpl = catalog && layouts ? { catalog, layouts } : undefined;
  return serializeMd({ slides: [{ ...sl, layout: resolved }] }, tpl);
}

export function zodErr(issues: { path: PropertyKey[]; message: string }[]): string {
  return issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ");
}

/** Slides whose Mermaid has NO native renderer → they would silently vanish from a
 *  headless (no-rasterizer) PPTX export. */
function unconvertibleMermaidSlides(deck: DeckIR): number[] {
  const out: number[] = [];
  deck.slides.forEach((sl, i) => {
    if (sl.mermaidBlock && mermaidToDiagramSpec(sl.mermaidBlock.mermaid) === null) out.push(i);
  });
  return out;
}

// ── open / read ──
export async function openProjectBytes(s: Session, bytes: Uint8Array) {
  const { deck, template, meta } = await openProject(bytes);
  s.deck = deck;
  s.template = template;
  s.catalog = buildCatalog(template);
  s.meta = { templateName: meta.templateName, savedAt: meta.savedAt };
  s.dirty = false;
  s.parseNotices = []; // an opened .pptx isn't Markdown-parsed — no parse-time notices apply
  return { slideCount: deck.slides.length, diagnostics: rulesOn(diagnoseDeck(deck, s.catalog, template.layouts, template.themeColors, template.themeFonts), s.disabledReviewRules) };
}

/** Start a FRESH project from the agent's own .pptx template + optional Markdown. Reuses the exact
 *  engine path as the GUI's Draft flow (parseMd → distillDeck), so "submit Markdown, get well-fitted
 *  slides on this template" works with zero new layout logic. With no Markdown, yields a valid
 *  single-slide deck the agent can then fill.
 *  #148: parseMdReport/distillDeckReport (report variants of the same parseMd/distillDeck) additionally
 *  surface parse-time fallbacks (dropped 2nd table) + auto-split info as diagnostics — the deck itself
 *  is byte-identical either way. */
export async function newProject(s: Session, templateBytes: Uint8Array, markdown?: string) {
  const template = await loadTemplate(templateBytes);
  const catalog = buildCatalog(template);
  assertTemplateUsable(catalog); // reject a structurally-unusable master, never-silent
  const { deck: parsed, notices } = parseMdReport(markdown?.trim() ? markdown : "# Untitled", catalog);
  const { deck, offsets } = distillDeckReport(parsed, catalog);
  s.template = template;
  s.catalog = catalog;
  s.deck = deck;
  s.meta = { templateName: "", savedAt: undefined };
  s.dirty = true; // a fresh, unsaved project
  s.parseNotices = notices.map((n) => ({ ...n, slideIndex: offsets[n.slideIndex] ?? n.slideIndex }));
  const diagnostics = rulesOn([...diagnoseDeck(deck, catalog, template.layouts, template.themeColors, template.themeFonts), ...parseNoticesToIssues(deck, s.parseNotices), ...splitInfoIssues(deck, offsets)], s.disabledReviewRules);
  return { slideCount: deck.slides.length, diagnostics };
}

export function getDeck(s: Session): DeckIR {
  return requireLoaded(s).deck;
}
export function getDeckMarkdown(s: Session): string {
  // ADR-0030 stage B: serialize through the binding authority (catalog resolves auto, layouts feed
  // slideBindingPlan) — the catalog-free readout resolved auto slides to canonical FALLBACK names and
  // mislabeled content whenever that name disagreed with the real binding (#144).
  const { deck, catalog, template } = requireLoaded(s);
  return serializeMd(deck, { catalog, layouts: template.layouts });
}
export function getSlideMarkdown(s: Session, i: number): string {
  const { deck, catalog, template } = requireLoaded(s);
  assertIndex(deck, i);
  return slideToMarkdown(deck, i, catalog, template.layouts);
}
/** Body capacity (max bullets / chars-per-bullet) for THIS template's content layout — a
 *  deck-level constant from contentBodyBox, robust on alien templates. Surfaced on the
 *  diagnose read so an agent fixing overflow sees the target WITHOUT get_slide_fix_request. */
function budgetOf(catalog: LayoutCatalog): { maxBullets: number; charsPerBullet: number } | null {
  const box = contentBodyBox(catalog);
  return box ? { maxBullets: maxBullets(box), charsPerBullet: box.charsPerLine } : null;
}

export function getDiagnostics(s: Session): { budget: { maxBullets: number; charsPerBullet: number } | null; issues: DeckIssue[]; disabledReviewRules?: ReviewRuleId[] } {
  const { deck, catalog, template } = requireLoaded(s);
  // ADR-0030 stage A: pass the raw layouts so diagnoseDeck can surface unbound content (#97 ②a / #135).
  // #148: parseNotices (e.g. a dropped 2nd table) live on the session — deck-diagnostics can't
  // reconstruct them from `deck` alone, so every read merges the persisted notices back in.
  // #247: off の規則は落とし、何が off かを添える（未指定＝空なら key ごと無し → payload は従来と byte-identical）。
  const issues = rulesOn([...diagnoseDeck(deck, catalog, template.layouts, template.themeColors, template.themeFonts), ...parseNoticesToIssues(deck, s.parseNotices), ...densityIssues(deck, template.styleDensity)], s.disabledReviewRules);
  return s.disabledReviewRules.size ? { budget: budgetOf(catalog), issues, disabledReviewRules: disabledRuleIds(s.disabledReviewRules) } : { budget: budgetOf(catalog), issues };
}
export function getCatalog(s: Session) {
  const { catalog, template } = requireLoaded(s);
  const health = assessTemplateHealth(catalog);
  // Ship the body budget alongside the layout catalog so capabilities is actionable — the agent sees
  // "this template holds ~N bullets/chars" without a separate get_deck_issues call.
  return { summary: deckCapabilities(catalog, health.status) + augmentCapabilityNote(catalog, template.layouts), health, budget: budgetOf(catalog), legend: LAYOUT_LEGEND, entries: summarizeLayouts(catalog) };
}

/** Lean accessor for the authoring guides / contract digest: the loaded layout catalog + body budget
 *  WITHOUT the capabilities summary + health assessment getCatalog computes (those ship only from
 *  get_template_capabilities). The digest rides every session entry AND every list_documents row, so
 *  it must not re-run deckCapabilities/assessTemplateHealth each time. requireLoaded → never-silent. */
export function entriesAndBudget(s: Session): { entries: LayoutCatalog; budget: { maxBullets: number; charsPerBullet: number } | null } {
  const { catalog } = requireLoaded(s);
  return { entries: catalog, budget: budgetOf(catalog) };
}

/** Reject a structurally-unusable master (no title/body role even after recovery) at intake
 *  — a connected agent gets a clear error instead of silently building title-less slides. */
function assertTemplateUsable(catalog: LayoutCatalog): void {
  const health = assessTemplateHealth(catalog);
  if (health.status === "rejected") {
    const reason = health.findings.filter((f) => f.level === "block").map((f) => f.message).join(" ");
    throw new Error(`このテンプレートは使用できません: ${reason}`);
  }
}
export function getProjectMeta(s: Session) {
  const { deck } = requireLoaded(s);
  return {
    templateName: s.meta.templateName,
    savedAt: s.meta.savedAt,
    slideCount: deck.slides.length,
    dirty: s.dirty,
    root: s.root,
  };
}

// ── deterministic mutations (the agent supplies the content; the engine fits/validates) ──

/** The uniform tail every deterministic mutation returns (Theme 3 / S3): post-edit diagnostics + this
 *  template's body budget. Converging the 6 mutations onto ONE sibling shape lets the agent branch on
 *  the same fields whichever lever it pulled, and gives commitMutation a `changed` flag to gate no-ops
 *  on (a no-op mutation must not bump rev / push undo / fan out deckChanged). */
/** #148: replace slide `i`'s persisted parse notices with freshly-parsed ones — called whenever slide
 *  `i`'s content is re-derived from new Markdown, so a stale notice (e.g. a table-drop that a later
 *  edit fixed) doesn't linger, and a newly-introduced one isn't missed. */
function replaceSlideNotices(s: Session, i: number, fresh: readonly ParseNotice[]): void {
  s.parseNotices = [...s.parseNotices.filter((n) => n.slideIndex !== i), ...fresh.map((n) => ({ ...n, slideIndex: i }))];
}

export function fitTail(s: Session, deck: DeckIR, catalog: LayoutCatalog, layouts: TemplateData["layouts"]): { diagnostics: DeckIssue[]; budget: { maxBullets: number; charsPerBullet: number } | null } {
  // ADR-0030 stage A: pass the raw layouts so every mutation's tail surfaces unbound content too — the
  // new_project → edit → get_deck_issues loop must not have a blind spot vs get_deck_issues (#97 ②a / #135).
  // #148: same for the session's persisted parse notices (a dropped 2nd table etc.).
  const diagnostics = rulesOn([...diagnoseDeck(deck, catalog, layouts, s.template?.themeColors, s.template?.themeFonts), ...parseNoticesToIssues(deck, s.parseNotices)], s.disabledReviewRules);
  return { diagnostics, budget: budgetOf(catalog) };
}

export function applySlideMarkdown(s: Session, i: number, markdown: string) {
  const { deck, catalog, template } = requireLoaded(s);
  assertIndex(deck, i);
  const before = slideToMarkdown(deck, i, catalog, template.layouts);
  const { deck: parsedDeck, notices: parsedNotices } = parseMdReport(markdown, catalog);
  const parsedSlide = parsedDeck.slides[0];
  if (!parsedSlide) return { ok: false as const, error: "Markdown からスライドを解釈できませんでした（空？）。" };
  // #220 B3 (shared with the GUI's reconcileSlideEdit): a broken ```diagram is never stored — rejected
  // whole (modeled, nothing saved); a figure/table/code block the edit omits is carried from the old slide.
  const figErr = editedDiagramError(parsedSlide);
  if (figErr) throw new GuardError(`\`\`\`diagram の YAML が不正なため適用しません（スライドは変更していません）: ${figErr}`, "invalid-argument");
  const slides = [...deck.slides];
  slides[i] = carryOmittedBlocks(deck.slides[i], parsedSlide);
  const check = DeckIRSchema.safeParse({ ...deck, slides });
  if (!check.success) return { ok: false as const, error: zodErr(check.error.issues) };
  s.deck = check.data;
  // #148: notices track the FRESHLY-parsed slide, not the old one — but `markdown` may contain `---`
  // and parse into MULTIPLE blocks (only slides[0] is ever applied, same as `parsedSlide` above), so
  // only slideIndex===0 notices belong to slide i — a 2nd block's own notice must NOT attach here.
  replaceSlideNotices(s, i, parsedNotices.filter((n) => n.slideIndex === 0));
  const afterMd = slideToMarkdown(s.deck, i, catalog, template.layouts);
  const changed = afterMd !== before;
  s.dirty = s.dirty || changed;
  return { ok: true as const, changed, beforeMd: before, afterMd, ...fitTail(s, s.deck, catalog, template.layouts) };
}

export function applyDeckMarkdown(s: Session, markdown: string) {
  const { deck, catalog, template } = requireLoaded(s);
  const tpl = { catalog, layouts: template.layouts };
  const before = serializeMd(deck, tpl);
  const { deck: parsedDeck, notices: parsedNotices } = parseMdReport(markdown, catalog);
  const check = DeckIRSchema.safeParse(parsedDeck);
  if (!check.success) return { ok: false as const, error: zodErr(check.error.issues) };
  const changed = serializeMd(check.data, tpl) !== before;
  s.deck = check.data;
  s.parseNotices = parsedNotices; // #148: the WHOLE deck is fresh-parsed, so notices reset 1:1 (no remap needed — no distill here)
  s.dirty = s.dirty || changed;
  return { ok: true as const, changed, slideCount: s.deck.slides.length, ...fitTail(s, s.deck, catalog, template.layouts) };
}

/** Deterministic lever: split overflowing content slides across more slides WITHOUT
 *  shrinking fonts. The whole point of harness-over-model — never make the agent re-do it. */
export function distill(s: Session) {
  const { deck, catalog, template } = requireLoaded(s);
  const { deck: fitted, newIndices, offsets } = distillDeckReport(deck, catalog);
  const changed = fitted.slides.length !== deck.slides.length;
  s.deck = fitted;
  // #148: a split shifts every downstream slide's index — remap persisted parse notices the same way
  // distillDeckReport remapped the slides, and merge in this pass's OWN split-info issues.
  s.parseNotices = s.parseNotices.map((n) => ({ ...n, slideIndex: offsets[n.slideIndex] ?? n.slideIndex }));
  s.dirty = s.dirty || changed;
  const tail = fitTail(s, fitted, catalog, template.layouts);
  const diagnostics = [...tail.diagnostics, ...splitInfoIssues(fitted, offsets)];
  // #243:旧→新 index 対応表。changed:false（分割なし）なら空 — 既存クライアント非破壊の追加フィールド。
  const indexMap = changed ? buildIndexMap(offsets, fitted.slides.length) : [];
  return { ok: true as const, changed, changedSlides: newIndices, indexMap, before: deck.slides.length, after: fitted.slides.length, ...tail, diagnostics };
}

/** Deterministic lever: turn a key-value bullet run on one slide into a GFM table. When there is no
 *  key-value run to convert, that is a legitimate NON-outcome (ok:true, changed:false,
 *  status:"not-applicable") — NOT a failure (ADR-0015: don't let a no-op wear an error mask). */
export function visualizeKeyValue(s: Session, i: number) {
  const { deck, catalog, template } = requireLoaded(s);
  assertIndex(deck, i);
  const before = slideToMarkdown(deck, i, catalog, template.layouts);
  const notApplicable = () => ({ ok: true as const, changed: false as const, status: "not-applicable" as const, beforeMd: before, ...fitTail(s, deck, catalog, template.layouts) });
  const fixed = visualizeKeyValueMd(before);
  if (!fixed) return notApplicable();
  const { deck: fixedDeck, notices: fixedNotices } = parseMdReport(fixed, catalog);
  const newSlide = fixedDeck.slides[0];
  if (!newSlide) return notApplicable();
  const slides = [...deck.slides];
  slides[i] = newSlide;
  s.deck = { ...deck, slides };
  // #148: slide i's content was just re-derived from fresh Markdown — filtered to slideIndex===0 for
  // the same reason as applySlideMarkdown (visualizeKeyValueMd always emits single-slide Markdown
  // today, so this is a symmetry/defensive filter rather than an active bug, per review on #197).
  replaceSlideNotices(s, i, fixedNotices.filter((n) => n.slideIndex === 0));
  s.dirty = true;
  return { ok: true as const, changed: true as const, beforeMd: before, afterMd: slideToMarkdown(s.deck, i, catalog, template.layouts), ...fitTail(s, s.deck, catalog, template.layouts) };
}

/** Set a slide's figure from a DiagramSpec source (yaml/json) or Mermaid (validated → YAML). Replaces the
 *  diagram (a coexisting Mermaid is kept) / GRADUATES a Mermaid block, or `figure` (#392 段 3) = the n-th figure
 *  (range-checked); a text-only slide (S5) ADDS one at the 1-based body ORDINAL `placeholderIdxArg` (default
 *  1) of the RESOLVED layout (role-wise, alien-safe; none → rejected). `created`: add (true) vs replace. */
export function setDiagram(s: Session, i: number, source: string, format: DiagramFormat, placeholderIdxArg?: string, figure?: number) {
  const { deck, catalog, template } = requireLoaded(s);
  assertIndex(deck, i);
  const slide = deck.slides[i];
  const targetErr = figureTargetError(slide, figure); // shared with the GUI's applyFigureYaml target (R8)
  if (targetErr) return { ok: false as const, error: targetErr };
  const created = !slide.diagram && !slide.mermaidBlock;
  // Placement guard first — a figureless slide with no body region rejects with 配置先 BEFORE any
  // source-parse error (pre-S5 order): require a body region on the resolved layout (role-based = alien-safe).
  let placeholderIdx = placeholderIdxArg; // replace: optional retarget to another region
  if (created) {
    const { layoutName, bodyCount } = resolvedBodyCount(slide, i, deck.slides.length, catalog); // shared with the GUI rescue (#220 A2)
    const n = Number(placeholderIdxArg ?? "1");
    if (bodyCount < 1 || !Number.isInteger(n) || n < 1 || n > bodyCount) {
      return { ok: false as const, error: `このスライドのレイアウト（${layoutName}）に図の配置先（body 領域）がありません、または placeholderIdx が範囲外です（1..${bodyCount}）。` };
    }
    placeholderIdx = String(n);
  }
  const src = figureSourceToYaml(source, format);
  if ("error" in src) return { ok: false as const, error: src.error };
  const before = slideToMarkdown(deck, i, catalog, template.layouts);
  // Replace / graduate / add-and-coexist shared with the GUI's applyFigureYaml (#220); pin kept (A2).
  const slides = [...deck.slides];
  slides[i] = placeFigureYaml(slide, src.yaml, { placeholderIdx, figure });
  s.deck = { ...deck, slides };
  const afterMd = slideToMarkdown(s.deck, i, catalog, template.layouts);
  const changed = afterMd !== before;
  s.dirty = s.dirty || changed;
  return { ok: true as const, changed, created, beforeMd: before, afterMd, ...fitTail(s, s.deck, catalog, template.layouts) };
}

/** Apply a DESIGN intent — the spatial half of two-stage editing — to a slide's figure.
 *  The agent emits a tiny DesignIntent (ops array): regionSplit (text-left/right/diagram-only)
 *  / emphasize(nodeId) / relayout(TB/LR/RL/BT); the ENGINE computes + CLAMPS the geometry.
 *  Only meaningful on a slide that HAS a figure — figureless is rejected (not a silent no-op),
 *  and `changed` reports whether the intent actually altered the slide (e.g. unknown nodeId
 *  or a relayout to the same direction → no-op, surfaced rather than hidden). */
export function applyDesignIntent(s: Session, i: number, intentRaw: string) {
  const { deck, catalog, template } = requireLoaded(s);
  assertIndex(deck, i);
  const slide = deck.slides[i];
  if (!slide.diagram && !slide.mermaidBlock) {
    return { ok: false as const, error: "このスライドには図がありません（design intent は図 / mermaid を持つスライドにのみ適用できます）。" };
  }
  const intent = parseDesignIntent(intentRaw);
  if (!intent) {
    return { ok: false as const, error: 'DesignIntent を解釈できませんでした（ops 配列の JSON。例: [{"op":"relayout","direction":"LR"}]）。' };
  }
  const before = slideToMarkdown(deck, i, catalog, template.layouts);
  const { slide: applied, skipped } = applyDesignIntentReport(slide, intent);
  // STRUCTURAL changed — a design op can move diagram.placeholderIdx / layout, which serializeMd DROPS
  // (a single-body figure's diagram fence carries no idx, and slideToMarkdown re-resolves layout:"auto").
  // Deriving `changed` from an afterMd diff would MISS such an edit → commitMutation's no-op re-sync would
  // then silently revert it. Deep-compare the applied SlideIR instead so changed:false ⟺ content-unchanged.
  const changed = JSON.stringify(applied) !== JSON.stringify(slide);
  // `skipped` names ops that took no effect (e.g. an emphasize whose nodeId the AI renamed away) so the
  // agent gets a precise, actionable reason + the ids that DO exist (#13).
  if (!changed) return { ok: true as const, changed: false as const, skipped, beforeMd: before, afterMd: before, ...fitTail(s, deck, catalog, template.layouts) };
  const slides = [...deck.slides];
  slides[i] = applied;
  const check = DeckIRSchema.safeParse({ ...deck, slides });
  if (!check.success) return { ok: false as const, error: zodErr(check.error.issues) };
  s.deck = check.data;
  s.dirty = true;
  return { ok: true as const, changed: true as const, skipped, beforeMd: before, afterMd: slideToMarkdown(s.deck, i, catalog, template.layouts), ...fitTail(s, s.deck, catalog, template.layouts) };
}

/** The fix PACKET the agent fulfills AS the LLM (inverted aiFix: constraints + diagnosis
 *  in, the agent returns the edited Markdown which it then sends to apply_slide_markdown). */
export function getSlideFix(s: Session, i: number) {
  const { deck, catalog, template } = requireLoaded(s);
  assertIndex(deck, i);
  const issues = rulesOn(diagnoseDeck(deck, catalog, template.layouts, template.themeColors, template.themeFonts), s.disabledReviewRules).filter((d) => d.slideIndex === i);
  const fix = buildSlideFix(slideToMarkdown(deck, i, catalog, template.layouts), issues, contentBodyBox(catalog));
  return { requestText: slideFixRequest(fix), currentMarkdown: fix.currentMarkdown, issues, budget: fix.budget };
}

export function validate(s: Session) {
  const { deck } = requireLoaded(s);
  const check = DeckIRSchema.safeParse(deck);
  const deckErrors = check.success ? [] : check.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`);
  const blocked = unconvertibleMermaidSlides(deck);
  const diagramErrors = invalidDiagrams(deck.slides); // #587: a rejected ```diagram exports empty → not ok
  return {
    ok: deckErrors.length === 0 && diagramErrors.length === 0,
    deckErrors,
    diagramErrors,
    exportReadiness: blocked.length ? ("blocked" as const) : ("native-ok" as const),
    unconvertibleMermaidSlides: blocked,
  };
}

// ── persist / export (caller decides base64-over-stdio vs writing under --root) ──
/** #633: markSaved=false is a READ (the collab GUI's pull) — the same bytes, but dirty/savedAt stay untouched. */
export async function saveProjectBytes(s: Session, mark = true): Promise<Uint8Array> {
  const { deck, template } = requireLoaded(s);
  const savedAt = new Date().toISOString();
  const bytes = await bundleProject(deck, template, { templateName: s.meta.templateName, savedAt });
  if (mark) markSaved(s, savedAt);
  return bytes;
}
export function markSaved(s: Session, savedAt = new Date().toISOString()): void { s.meta = { ...s.meta, savedAt }; s.dirty = false; }

/** The headless-export gate for Mermaid with no native renderer (export_pptx / export_pdf): reject, or drop and report. */
export function withoutUnconvertibleMermaid(deck: DeckIR, mode: "reject" | "skip"): { deck: DeckIR; skipped: number[] } {
  const skipped = unconvertibleMermaidSlides(deck);
  if (!skipped.length) return { deck, skipped };
  if (mode === "reject") {
    throw new Error(
      `変換不能な Mermaid 図があり headless export では消失します（slide ${skipped.map((i) => i + 1).join(", ")}）。` +
        `set_diagram で native 図に変換するか、GUI クライアントでラスタライズしてください。`,
    );
  }
  return { deck: { ...deck, slides: deck.slides.map((sl, i) => (skipped.includes(i) ? { ...sl, mermaidBlock: undefined } : sl)) }, skipped };
}

/** Native-vector-only headless export (no SVG rasterizer → all native DiagramSpec/tables
 *  become editable PPTX shapes). Unconvertible Mermaid would silently VANISH, so reject by
 *  default (never-silent); "skip" omits + reports those slides. charts "native" (#554) exports
 *  pie/xychart/radar as native charts and reports {native, shapes} figure counts (never-silent). */
const brokenSlides = (broken: readonly { slideIndex: number }[]) => `スライド ${[...new Set(broken.map((b) => b.slideIndex + 1))].join("・")} `;

/** #1093: PDF / PNG are written without a figure that is not valid; the result names it. Nothing when all are drawn. */
export function missingFigures(deck: DeckIR): { diagramErrors?: { slideIndex: number; message: string }[] } {
  const broken = invalidDiagrams(deck.slides);
  return broken.length ? { diagramErrors: broken } : {};
}

export async function exportPptxBytes(
  s: Session,
  onUnsupportedMermaid: "reject" | "skip" = "reject",
  charts: ChartsMode = "shapes",
): Promise<{ bytes: Uint8Array; skipped: number[]; charts?: { native: number; shapes: number }; svgOnly?: number[] }> {
  const { deck, template } = requireLoaded(s);
  const broken = invalidDiagrams(deck.slides); // #1093: say which slide, before the painter stops on it
  if (broken.length) throw new GuardError(`${brokenSlides(broken)}の図が正しくないため、PPTX を書き出せません。${broken[0].message}`, "diagram-invalid", { slideIndex: broken[0].slideIndex, diagramErrors: broken });
  const { deck: exportDeck, skipped: blocked } = withoutUnconvertibleMermaid(deck, onUnsupportedMermaid);
  const svgOnly: number[] = []; // slides whose SVG picture has no PNG beside it (no renderer here): blank in apps that can't read SVG
  const onSvgWithoutPng = (i: number) => svgOnly.push(i);
  const done = (bytes: Uint8Array) => ({ bytes, skipped: blocked, ...(svgOnly.length ? { svgOnly } : {}) });
  if (charts === "shapes") return done(await generatePptx(exportDeck, template, undefined, { onSvgWithoutPng })); // native-vector only
  const counts = { native: 0, shapes: 0 };
  const bytes = await generatePptx(exportDeck, template, undefined, { charts, onFigure: (f) => counts[f]++, onSvgWithoutPng });
  return { ...done(bytes), charts: counts };
}
