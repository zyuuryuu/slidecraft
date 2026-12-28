/**
 * ai-apply.ts — apply an AI edit RESULT to a slide. Pure logic (R2): no DOM / Tauri.
 *
 * The AI "diagram-edit" mode returns a BARE DiagramSpec YAML (not Markdown). If the adopt path
 * parses it as Markdown it yields no diagram — so the figure edit is silently lost and the OLD
 * diagram is kept ("採用しても反映されない"). This detects that case and swaps the new YAML into
 * the slide's existing diagram.
 */
import type { SlideIR } from "./slide-schema";
import { figureSourceToYaml, placeFigureYaml, resolvedBodyCount, editedDiagramError, figureTargetError } from "./apply-slide-edit";
import { slideFigures } from "./slide-figures";
import { diagramFigureNumbers } from "./slide-figure-edit";
import type { LayoutCatalog } from "./template-catalog";
import { parseMd } from "./md-parser";
import { serializeMd, type SerializeTemplate } from "./md-serializer";
import { reconcileEdit } from "./ai-reconcile";
import { validateStructure, validateCondense } from "./ai-validate";

/** DiagramSpec YAML anchors — the first meaningful line of a spec is one of these top-level keys. */
const SPEC_KEY = /^\s*(type|nodes|edges|direction|title|classDefs|groups|lanes|fragments|activations|quadrant|gantt|xychart|pie|scatter|radar|kpi|layout)\s*:/;

/** Remove fenced ```diagram / ```mermaid blocks from Markdown — for text-only comparisons (the figure
 *  is validated/carried separately, so its numbers must not count as text-condense facts). */
function stripFigureFences(md: string): string {
  return md.replace(/```(?:diagram|mermaid)[^\n]*\n[\s\S]*?```/g, "").replace(/\n{3,}/g, "\n\n");
}

/**
 * Clean a figure-YAML candidate as a ~3B model tends to return it: unwrap a ```lang … ``` fence, and
 * drop a natural-language preamble ("はい、こちらが図です:") before the first DiagramSpec key. A normal
 * Markdown edit (no spec key) is returned unchanged and then fails validation downstream.
 */
function sanitizeFigureSource(raw: string): string {
  let t = raw.trim();
  const fence = t.match(/^```[^\n]*\n([\s\S]*?)\n?```$/);
  if (fence) t = fence[1].trim();
  const lines = t.split("\n");
  const start = lines.findIndex((l) => SPEC_KEY.test(l));
  if (start > 0) t = lines.slice(start).join("\n");
  return t;
}

/**
 * If `raw` is (or wraps) a valid DiagramSpec YAML, apply it as the slide's figure; otherwise null (not
 * a figure-YAML edit — the caller falls back to the Markdown path). The raw is first sanitized (fence
 * unwrap + prose-preamble strip) so a ```yaml-fenced or "はい、図です:"-prefixed edit still applies
 * instead of leaking to the code path. Placement (replace / graduate / add-and-coexist, pin kept) is
 * placeFigureYaml, shared with MCP. GUI-shell rescue (#220 A2, needs `ctx`): an ADD onto a pin with NO body
 * region re-autos — where MCP set_diagram rejects, the adoption path has no reject channel.
 */
export interface FigureLayoutCtx { index: number; total: number; catalog: LayoutCatalog }
export function applyFigureYaml(slide: SlideIR, raw: string, ctx?: FigureLayoutCtx, figure?: number): SlideIR | null {
  const src = figureSourceToYaml(sanitizeFigureSource(raw), "yaml");
  if ("error" in src) return null; // invalid → not a figure-YAML edit
  // #392 段 3: `figure` = the n-th figure to replace (MCP set_slide_diagram's `figure`); out of range → null.
  if (figure !== undefined) return figureTargetError(slide, figure) ? null : placeFigureYaml(slide, src.yaml, { figure });
  const adding = !slide.diagram && !slide.mermaidBlock;
  const bodyless = adding && ctx && slide.layout !== "auto" && resolvedBodyCount(slide, ctx.index, ctx.total, ctx.catalog).bodyCount < 1;
  return placeFigureYaml(bodyless ? { ...slide, layout: "auto" } : slide, src.yaml);
}

/** A slide's current figure as its fenced source block (```diagram / ```mermaid), or undefined. `figure`
 *  (#392 段 3) = the n-th figure (diagram / Mermaid in source order, 1-based); omitted = the first. */
export function figureFence(slide: SlideIR, figure?: number): string | undefined {
  if (figure !== undefined) {
    const f = slideFigures(slide)[(diagramFigureNumbers(slide)[figure - 1] ?? 0) - 1];
    return f?.kind === "diagram" ? "```diagram\n" + f.yaml + "\n```" : f?.kind === "mermaid" ? "```mermaid\n" + f.mermaid + "\n```" : undefined;
  }
  if (slide.diagram) return "```diagram\n" + slide.diagram.yaml + "\n```";
  if (slide.mermaidBlock) return "```mermaid\n" + slide.mermaidBlock.mermaid + "\n```";
  return undefined;
}

/** The before/after sides of a figure-edit change preview. */
export interface FigureEditPreview {
  /** The slide's current figure source (fenced), or "" when the edit ADDS a figure to a figureless slide. */
  beforeMd: string;
  /** The new figure source (fenced). */
  afterMd: string;
}

/**
 * Preview a diagram-edit as a FIGURE-SOURCE diff (YAML-vs-YAML) instead of full-Markdown-vs-raw-YAML.
 * The AI diagram-edit mode returns a bare DiagramSpec YAML; diffing it against the whole slide's
 * Markdown misaligns visually. Return the old vs new fenced figure block so the reviewer sees exactly
 * the diagram change. Returns null when `raw` is not a figure-YAML edit (caller uses the Markdown diff).
 * Pure (R2).
 */
export function previewFigureEdit(slide: SlideIR, raw: string, ctx?: FigureLayoutCtx, figure?: number): FigureEditPreview | null {
  const applied = applyFigureYaml(slide, raw, ctx, figure);
  if (!applied) return null;
  return { beforeMd: figureFence(slide, figure) ?? "", afterMd: figureFence(applied, figure) ?? raw.trim() };
}

/** What an AI content edit resolves to, computed BEFORE adoption. */
export interface SlideEditReconcile {
  /** The reconciled slide that will actually be committed (structure restored from `old`). */
  slide: SlideIR;
  /** Human advisories to show in the review — structure restored / numbers-or-language changed /
   *  a broken figure kept as-is. Empty when the edit is clean. */
  warnings: string[];
}

/**
 * Reconcile + VALIDATE an AI content edit into what will actually be applied — computed at REVIEW
 * time (before 採用), not after. This puts validation on the adoption gate: the reviewer sees the
 * real reconciled result + any advisory and decides 採用/却下; once adopted the slide is valid and
 * always renders (no post-hoc blocking). Returns null when the AI output doesn't parse to a slide.
 * A broken figure is dropped so the OLD valid one is carried (and flagged), never a broken render.
 * `tpl` (ADR-0030 stage B, #155) feeds the before-side serialization the binding authority, so a
 * title the name-based readout would drop (closing-vocabulary auto slide) still counts in the
 * fact-check — without it a number lost from that title went undetected.
 */
export function reconcileSlideEdit(old: SlideIR, rawMd: string, tpl?: SerializeTemplate): SlideEditReconcile | null {
  // tpl.catalog rides into parse/reconcile/validate so a REAL-name title pin keeps its namespace
  // across the whole edit round (#453) — without tpl, all three fall back to the name rule as before.
  const newSlide = parseMd(rawMd, tpl?.catalog).slides[0];
  if (!newSlide) return null;
  const figErr = editedDiagramError(newSlide); // shared with MCP set_slide_markdown (which rejects instead)
  const edited = figErr ? { ...newSlide, diagram: undefined } : newSlide;
  const reconciled = reconcileEdit(old, edited, tpl?.catalog);
  const verdict = validateStructure(old, edited, "edit", tpl?.catalog);
  // C: a text-only edit that drops the ```diagram fence still keeps the figure — reconcileEdit carries
  // the OLD figure (and its numbers) back into `reconciled`. So don't let the condense fact-check count
  // the figure's numbers as "lost" when the output has no figure — strip the figure from the before-side
  // (mirrors validateStructure's deliberate figure-drop exception on kind='edit'). When the output DOES
  // carry a figure, keep it so a real figure-number drift is still caught.
  const oldMd = serializeMd({ slides: [old] }, tpl);
  const afterHasFigure = /```(?:diagram|mermaid)/.test(rawMd);
  const cond = validateCondense(afterHasFigure ? oldMd : stripFigureFences(oldMd), rawMd);
  const factMsgs = cond.violations.filter((w) => w.kind === "fact" || w.kind === "language").map((w) => w.detail);
  const warnings: string[] = [];
  if (figErr) warnings.push(`図の編集結果が不正なため、図は元のまま適用します（${figErr}）`);
  if (verdict.violations.length > 0) warnings.push(`構造を元から復元します（${verdict.violations.map((v) => v.detail).join(" / ")}）`);
  if (factMsgs.length > 0) warnings.push(`⚠ 数値/言語が変化しています（${factMsgs.join(" / ")}）`);
  return { slide: reconciled, warnings };
}

/**
 * Fallback-path transparency (ADR-0019 observability). Trigger = a per-slide edit on a slide that HAS a
 * figure could NOT be used as ops (parseDiagramEditOps null) so it fell to the whole-slide reconcile
 * path AND that path reports drift. NOTE the trigger is "couldn't parse as ops", NOT "the model returned
 * full text" — it also fires on prose-wrapped or malformed ops (which #3C keeps out of the ops path), and
 * even a plain text edit on a figure slide that happens to drift. In all those the reconciled result
 * rolls back to a bare "変更なし"; the tag makes WHY legible (and is the same signal that arms the ops
 * auto-retry). Clean (no-drift) edits aren't tagged. Returns warnings unchanged when there's nothing to explain.
 */
export function figureFallbackTag(hadFigure: boolean, warnings: string[]): string[] {
  if (!hadFigure || warnings.length === 0) return warnings;
  return ["[opsフォールバック] 図の部分編集（ops）として受け取れず、スライド全体の編集として処理したため、以下のずれを検出しました。", ...warnings];
}
