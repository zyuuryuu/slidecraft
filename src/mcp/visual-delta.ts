/**
 * visual-delta.ts — get_deck_image `onlyChanged`: return only the slides whose DRAWING changed since this
 * session last returned them as an image. The re-check after an edit is the AI's most repeated visual
 * read; re-sending a 30-slide sheet (≈1,500 image tokens) to look
 * at the 1–3 slides it just edited is the dominant visual cost of the hot loop (ADR-0037 D5-2).
 *
 * Exact, not heuristic: layout is deterministic and the image is a pure function of the slide's
 * rendered markup (`renderSlideBody`, the same string the full sheet and get_slide_image draw), so
 * "changed" ⟺ "the hash of that markup without its page number (`shownKey`) was never returned as an image in this
 * session". Content-addressed: a slide that only moved (and so shows another number) is not re-sent, a slide whose drawing changed because something else changed (derived
 * agenda, template adjust) is. The bookkeeping is keyed by the Session object here (a WeakMap: gone with the
 * session; not in the deck, so not saved and not undoable; session.ts stays untouched — it is on R1's freeze list).
 */
import { createHash } from "node:crypto";
import type { Session } from "./session";
import {
  preparedDeck,
  renderSlideBody,
  shownKey,
  renderCellsPage,
  planDeckSheet,
  fitSheet,
  sheetRequest,
  requireBrowser,
  rasterizeHtml,
  type DeckSheetPlan,
} from "./slide-raster";

/** Bound on remembered drawings per session (a long session must not grow without limit; when the cap
 *  is hit the memory is reset, which only means the next onlyChanged call re-sends — never hides). */
export const SEEN_CAP = 4096;

const seenBySession = new WeakMap<Session, Set<string>>();
/** The drawings this session has already returned as images (created on first use). */
export function seenRenders(s: Session): Set<string> {
  let seen = seenBySession.get(s);
  if (!seen) seenBySession.set(s, (seen = new Set()));
  return seen;
}

export function renderHash(body: string): string {
  return createHash("sha256").update(body).digest("hex");
}

/** Record drawings the AI has just been shown as an image (call only after a successful rasterization). */
export function markSeen(s: Session, bodies: string[]): void {
  const seen = seenRenders(s);
  if (seen.size + bodies.length > SEEN_CAP) seen.clear();
  for (const b of bodies) seen.add(renderHash(b));
}

export type ChangedSheetMeta = Omit<DeckSheetPlan, "from"> & {
  /** 0-based indices drawn on this sheet (the cell labels), in deck order. */
  changed: number[];
  /** Slides whose drawing the AI already has (not re-sent). */
  unchanged: number;
  /** Changed slides left for the next onlyChanged call when not all of them fit on this sheet. */
  remaining: number;
};

/** Pure plan + page: changed slides as a contact sheet whose cells are the SAME size as the full sheet's
 *  (so the AI compares like with like), or html:null when nothing changed. */
export function renderChangedDeckHtml(
  session: Session,
  o: { columns?: number; maxSlides?: number },
  env: NodeJS.ProcessEnv = process.env,
): { html: string | null; meta: ChangedSheetMeta; bodies: string[] } {
  const p = preparedDeck(session);
  const total = p.prepared.slides.length;
  const { columns, maxSlides } = sheetRequest(o);
  const all = Array.from({ length: total }, (_, i) => ({ index: i, slideHtml: renderSlideBody(p, i) }));
  const seen = seenRenders(session);
  const changedAll = all.filter((c) => !seen.has(renderHash(shownKey(p, c.index))));
  const base = { total, unchanged: total - changedAll.length };
  if (changedAll.length === 0) {
    return { html: null, meta: { ...base, changed: [], remaining: 0, count: 0, truncated: false, columns: 0, rows: 0, cellW: 0, cellH: 0, width: 0, height: 0 }, bodies: [] };
  }
  // Cell size of the full default sheet for this deck (what the AI saw first), not "fill the width":
  // 2 changed slides then cost 2 thumbnails, not a full-width sheet of two big cells.
  const g = fitSheet(Math.min(maxSlides, changedAll.length), columns, planDeckSheet(total, { columns }, p.template.slideSize).cellW, p.template.slideSize);
  const cells = changedAll.slice(0, g.count);
  const remaining = changedAll.length - g.count;
  const page = renderCellsPage(p, cells, g, env);
  return { html: page.html, meta: { ...base, changed: cells.map((c) => c.index), remaining, truncated: remaining > 0, ...g }, bodies: page.bodies };
}

export type ChangedDeckImage = { meta: ChangedSheetMeta; png: { pngBase64: string; mimeType: "image/png" } | null };

/** The onlyChanged path of get_deck_image. Nothing changed → no browser launch, no image. */
export async function rasterizeChangedDeck(session: Session, o: { columns?: number; maxSlides?: number }, env: NodeJS.ProcessEnv = process.env): Promise<ChangedDeckImage> {
  const { html, meta, bodies } = renderChangedDeckHtml(session, o, env);
  if (html === null) return { meta, png: null };
  const browserPath = requireBrowser(env);
  const png = await rasterizeHtml(browserPath, html, { env, width: meta.width, height: meta.height });
  markSeen(session, bodies);
  return { meta, png: { pngBase64: png.toString("base64"), mimeType: "image/png" } };
}
