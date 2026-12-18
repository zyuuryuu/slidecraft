/**
 * slide-edit-route.ts — #106 P4 / ADR-0019: the ONE router from a model's reply for a single slide to
 * the slide it becomes (R8). Before P4 this branch lived only in the GUI (useDeckController
 * handleApplySlide / previewSlideEdit); the batch edit and the refine loop parsed every reply as
 * Markdown, so an ops reply failed there. Now all three doors call this function.
 *
 * Order (the GUI's, moved verbatim): figure YAML → figure CONTENT ops (P1) → placeholder TEXT ops
 * (setField, P2) → DATA ops (setCell…, P3) → design intent → full-slide Markdown (reconcile). The op
 * vocabularies are disjoint and a JSON array is never a DiagramSpec, so at most one route matches.
 *
 * Contract kept from P1–P3: a skipped op is announced (never silent); a malformed ops array falls back
 * to the Markdown path with a notice ("fallback"); when nothing applied, ops routes return the ORIGINAL
 * slide object. Exception (#764): an array that parses but MIXES op families is "rejected" — no slide,
 * the notice names the families — instead of becoming the body as the array's text. #776 widens it: an
 * array whose elements carry `op` but that no ops route accepted (a missing key, a bad value, an unknown
 * op) is "rejected" too, the notice naming the first bad element. Pure logic (R2).
 */
import type { SlideIR } from "./slide-schema";
import type { LayoutCatalog } from "./template-catalog";
import { serializeMd, type SerializeTemplate } from "./md-serializer";
import { autoSelectLayout } from "./template-loader";
import { parseDiagramEditOps, applyDiagramEditOps, checkDeleteIntent, buildOpsRetryInstruction, DiagramEditOpsSchema } from "./diagram-edit-ops";
import { routeFieldEdit, bareArray, FieldEditOpsSchema } from "./field-edit-ops";
import { routeDataEdit, DataEditOpsSchema } from "./chart-edit-ops";
import { parseDesignIntent, applyDesignIntentReport, DesignIntentSchema } from "./design-intent";
import { applyFigureYaml, figureFence, reconcileSlideEdit, figureFallbackTag, type FigureLayoutCtx } from "./ai-apply";

/** Which route a reply took. "fallback" = a malformed ops array handled as full Markdown (with notice) —
 *  since #776 only an array whose every element is a well-formed op yet a route still declined it.
 *  "rejected" = an ops array mixing op families (#764) or malformed (#776) — not applied (slide null, notice). */
export type SlideEditRoute = "figure-yaml" | "diagram-ops" | "field-ops" | "data-ops" | "design" | "markdown" | "fallback" | "rejected";

/** The routes that merge a partial edit into the existing slide (as opposed to a whole-slide rewrite). */
export const OPS_ROUTES: ReadonlySet<SlideEditRoute> = new Set<SlideEditRoute>(["diagram-ops", "field-ops", "data-ops", "design"]);

export interface RoutedSlideEdit {
  route: SlideEditRoute;
  /** The slide to commit. null only on the Markdown routes when the reply does not parse to a slide. */
  slide: SlideIR | null;
  /** Announced when the edit is applied (skipped ops, delete-intent advisories, malformed-ops fallback). */
  notices: string[];
  /** Shown at review time. Ops routes: = notices. Markdown routes: the fallback notice + reconcile advisories. */
  warnings: string[];
  /** How many ops took no effect (0 on the Markdown routes). */
  skipped: number;
  /** Markdown route only: a figure slide that drifted — the GUI may re-ask once for ops (ADR-0019 ①). */
  shouldRetry?: true;
  retryInstruction?: string;
}

export interface RouteSlideEditOpts {
  /** The user's request — enables the delete-intent cross-check on figure ops and the retry nudge. */
  instruction?: string;
  /** Binding authority for the Markdown route's reconcile (ADR-0030 stage B). */
  tpl?: SerializeTemplate;
  /** Figure-YAML placement context (GUI-shell rescue for a body-less pin, #220 A2). */
  figureCtx?: FigureLayoutCtx;
}

const opsResult = (route: SlideEditRoute, slide: SlideIR, notices: string[], skipped: number): RoutedSlideEdit =>
  ({ route, slide, notices, warnings: notices, skipped });

// ── #764: the op families, read off each route's own schema (R8: no second vocabulary list) ──
type OpSchema = { element: unknown };
type OpMember = { shape: { op: { value: unknown } }; safeParse: (v: unknown) => { success: boolean; error?: { issues: Array<{ path: PropertyKey[]; message: string }> } } };
/** Each op name of a route's array schema → the element schema for that op (read off the schema, R8). */
function opMembers(arr: OpSchema): Map<string, OpMember> {
  const el = arr.element as { options?: OpMember[]; shape?: OpMember["shape"] };
  const objs = el.options ?? (el.shape ? [el as OpMember] : []);
  return new Map(objs.map((o) => [String(o.shape.op.value), o]));
}
const OP_FAMILIES: ReadonlyArray<readonly [family: string, ops: ReadonlyMap<string, OpMember>]> = [
  ["diagram", opMembers(DiagramEditOpsSchema)], ["field", opMembers(FieldEditOpsSchema)],
  ["data", opMembers(DataEditOpsSchema)], ["design", opMembers(DesignIntentSchema)],
];
const opOf = (o: unknown): string | undefined => {
  const op = typeof o === "object" && o !== null ? (o as { op?: unknown }).op : undefined;
  return typeof op === "string" ? op : undefined;
};

/**
 * #764 — the ONE judge of "this ops array mixes op families" (GUI, refine/batch and MCP all reach it
 * through routeSlideEdit). A whole-reply array (bareArray: optionally ```-fenced) naming ops of 2+
 * families → the notice, naming each family by its first op; otherwise null (not an array, one family,
 * or no known op — those keep their pre-#764 routes).
 */
export function mixedOpsNotice(raw: string): string | null {
  const arr = bareArray(raw);
  if (!arr) return null;
  const seen = new Map<string, string>(); // family → its first op, in order of appearance
  for (const o of arr) {
    const op = opOf(o);
    if (op === undefined) continue;
    const family = OP_FAMILIES.find(([, ops]) => ops.has(op))?.[0];
    if (family && !seen.has(family)) seen.set(family, op);
  }
  if (seen.size < 2) return null;
  const named = [...seen].map(([family, op]) => `${op}（${family}）`).join("と ");
  return `[ops拒否] op の系統が混在: ${named}。1 回の返答の op は 1 系統だけにしてください（スライドは変更していません）。`;
}

/**
 * #776 — the ONE judge of "this ops array is malformed" (one family, but a missing key, a bad value or an
 * unknown op name). Called only after every ops route has declined the reply, so a reply any route
 * accepts never reaches it. A whole-reply array (bareArray) in which some element carries a string `op`
 * → the notice, naming the first bad element by position and what is wrong; otherwise null (not an
 * array, no element names an op — e.g. [1, 2] stays Markdown — or every element is a well-formed op).
 */
export function malformedOpsNotice(raw: string): string | null {
  const arr = bareArray(raw);
  if (!arr || !arr.some((o) => opOf(o) !== undefined)) return null;
  for (let i = 0; i < arr.length; i++) {
    const op = opOf(arr[i]);
    if (op === undefined) return reject(`[${i}] に op がありません`);
    const member = OP_FAMILIES.map(([, ops]) => ops.get(op)).find((m) => m !== undefined);
    if (!member) return reject(`[${i}] の op「${op}」は不明です`);
    const r = member.safeParse(arr[i]);
    if (!r.success) {
      const issue = r.error!.issues[0];
      const where = issue.path.length > 0 ? `.${issue.path.map(String).join(".")}` : "";
      return reject(`[${i}] ${op}${where}: ${issue.message}`);
    }
  }
  return null; // every element is a well-formed op of its family: not this judge's call
}
const reject = (why: string) =>
  `[ops拒否] op の配列の形が不正: ${why}。op の語彙と必須のキーを確かめてください（スライドは変更していません）。`;

/** Route one reply for `old` to the slide it becomes. See the module comment for the order. */
export function routeSlideEdit(old: SlideIR, raw: string, opts: RouteSlideEditOpts = {}): RoutedSlideEdit {
  const fig = applyFigureYaml(old, raw, opts.figureCtx);
  if (fig) return opsResult("figure-yaml", fig, [], 0);

  const mixed = mixedOpsNotice(raw);
  if (mixed) return { route: "rejected", slide: null, notices: [mixed], warnings: [mixed], skipped: 0 };

  const editOps = parseDiagramEditOps(raw);
  if (editOps) {
    const { slide, skipped } = applyDiagramEditOps(old, editOps);
    const notices = [
      ...skipped.map((sk) => sk.message),
      ...(opts.instruction ? checkDeleteIntent(old, editOps, opts.instruction).map((a) => a.message) : []),
    ];
    return opsResult("diagram-ops", slide, notices, skipped.length);
  }

  const field = routeFieldEdit(old, raw);
  const data = field ? null : routeDataEdit(old, raw);
  const partial = field ?? data;
  if (partial?.kind === "ops") {
    return opsResult(field ? "field-ops" : "data-ops", partial.slide, partial.notices, partial.notices.length);
  }
  const fallback = partial?.kind === "fallback" ? [partial.notice] : [];

  const intent = parseDesignIntent(raw);
  if (intent) {
    const { slide, skipped } = applyDesignIntentReport(old, intent);
    return opsResult("design", slide, skipped.map((sk) => sk.message), skipped.length);
  }

  const malformed = malformedOpsNotice(raw);
  if (malformed) return { route: "rejected", slide: null, notices: [malformed], warnings: [malformed], skipped: 0 };

  const route: SlideEditRoute = fallback.length > 0 ? "fallback" : "markdown";
  const rec = reconcileSlideEdit(old, raw, opts.tpl);
  if (!rec) return { route, slide: null, notices: fallback, warnings: fallback, skipped: 0 };
  // L4 / Option A: a figure slide that fell to the full-Markdown path AND drifted is tagged, and is the
  // trigger for a single ops-bias retry (the nudge needs the original instruction).
  const hadFigure = !!old.diagram || !!old.mermaidBlock;
  const shouldRetry = hadFigure && rec.warnings.length > 0;
  return {
    route, slide: rec.slide, notices: fallback, skipped: 0,
    warnings: [...fallback, ...figureFallbackTag(hadFigure, rec.warnings)],
    ...(shouldRetry ? { shouldRetry: true as const, ...(opts.instruction ? { retryInstruction: buildOpsRetryInstruction(old, opts.instruction) } : {}) } : {}),
  };
}

/**
 * The apply-time banner (GUI editNotice) for a routed edit: the notices joined, or null to clear a stale
 * banner. undefined = leave the banner as it is (figure YAML; an unparseable reply that has no notice).
 */
export function editNoticeOf(r: RoutedSlideEdit): string | null | undefined {
  if (r.route === "figure-yaml") return undefined;
  if (!r.slide && r.notices.length === 0) return undefined;
  return r.notices.length > 0 ? r.notices.join(" ｜ ") : null;
}

/** The review-time view of a routed edit (the AI panel's 変更プレビュー). rejected (#777) = the reply was
 *  refused (#764/#776): the preview is the slide as it is, nothing would be applied. */
export interface SlideEditPreview { afterMd: string; warnings: string[]; beforeMd?: string; shouldRetry?: boolean; retryInstruction?: string; rejected?: true }

/**
 * Figure routes diff the figure SOURCE (YAML-vs-YAML); text/data ops and Markdown diff the slide's
 * Markdown with its resolved layout. Design intent and an unparseable reply → null (the caller shows
 * the raw diff / nothing). A rejected reply (#764) → the slide as it is (no change) + the notice.
 */
export function previewRoutedEdit(
  old: SlideIR, raw: string, r: RoutedSlideEdit,
  ctx: { index: number; total: number; catalog?: LayoutCatalog; tpl?: SerializeTemplate },
): SlideEditPreview | null {
  if (r.route === "rejected") return { afterMd: serializeMd({ slides: [{ ...old, layout: autoSelectLayout(old, ctx.index, ctx.total, ctx.catalog) }] }, ctx.tpl), warnings: r.warnings };
  if (!r.slide || r.route === "design") return null;
  if (r.route === "figure-yaml") return { afterMd: figureFence(r.slide) ?? raw.trim(), warnings: [], beforeMd: figureFence(old) ?? "" };
  if (r.route === "diagram-ops") return { afterMd: figureFence(r.slide) ?? "", warnings: r.warnings, beforeMd: figureFence(old) ?? "" };
  const layout = autoSelectLayout(r.slide, ctx.index, ctx.total, ctx.catalog);
  const afterMd = serializeMd({ slides: [{ ...r.slide, layout }] }, ctx.tpl);
  if (OPS_ROUTES.has(r.route)) return { afterMd, warnings: r.warnings };
  return {
    afterMd, warnings: r.warnings,
    ...(r.shouldRetry ? { shouldRetry: true, ...(r.retryInstruction ? { retryInstruction: r.retryInstruction } : {}) } : {}),
  };
}

/** #777 — the AI panel's review preview: previewRoutedEdit + `rejected` when the router refused the reply,
 *  so Best-of-N can rank a candidate that changes nothing below the ones that apply. */
export function reviewPreviewOf(
  old: SlideIR, raw: string, r: RoutedSlideEdit,
  ctx: { index: number; total: number; catalog?: LayoutCatalog; tpl?: SerializeTemplate },
): SlideEditPreview | null {
  const p = previewRoutedEdit(old, raw, r, ctx);
  return p && r.route === "rejected" ? { ...p, rejected: true } : p;
}

/** A refused reply ranks below a full-Markdown drift (shouldRetry, +100) whatever its warning count. */
const REJECTED_PENALTY = 1000;

/**
 * #777 — Best-of-N candidate score (lower = better): warnings count 1 each, a full-Markdown drift +100,
 * a refused reply +1000, and no preview (design intent / unparseable) is worst (+∞), as before.
 */
export function scoreEditCandidate(p: SlideEditPreview | null): number {
  if (!p) return Number.POSITIVE_INFINITY;
  return (p.rejected ? REJECTED_PENALTY : 0) + (p.shouldRetry ? 100 : 0) + p.warnings.length;
}

/**
 * The refine/batch door: only a reply that is a whole bare JSON array is routed (a Markdown reply keeps
 * the caller's own Markdown path, byte-identical). Returns null for a non-array reply.
 */
export function routeOpsReply(old: SlideIR, raw: string, instruction?: string): RoutedSlideEdit | null {
  return bareArray(raw) ? routeSlideEdit(old, raw, { instruction }) : null;
}
