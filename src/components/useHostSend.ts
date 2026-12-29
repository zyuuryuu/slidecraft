/**
 * useHostSend.ts — P2.5 round-trip: a slide edited in a shared document is shown at once and sent to the host, which holds
 * the truth. Typing is sent when it pauses, a discrete edit immediately. What is unsent lives in UnsentQueue (#1304).
 */
import { useCallback, useEffect, useRef, type RefObject } from "react";
import i18n from "../i18n";
import type { LayoutCatalog } from "../engine/template-catalog";
import type { TemplateData } from "../engine/template-loader";
import type { DeckIR, SlideIR } from "../engine/slide-schema";
import { readoutLayout } from "../engine/readout-layout";
import { slideMarkdown } from "./deck-markdown";
import { UnsentQueue } from "./unsent-queue";
import type { CollabBridge } from "./useDeckController";

const PAUSE_MS = 600;

interface HostSendArgs {
  activeId: string;
  /** The deck in front. */
  deckRef: RefObject<DeckIR | null>;
  collabRef: RefObject<CollabBridge | null>;
  catalog: LayoutCatalog | undefined;
  templateData: TemplateData | null;
}

export function useHostSend({ activeId, deckRef, collabRef, catalog, templateData }: HostSendArgs) {
  const queue = useRef(new UnsentQueue());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<unknown>>(Promise.resolve());

  /** The bridge and the template are the ones of now, also when an earlier send has to end first. */
  const send = useCallback(async (earlier: Promise<unknown>) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const bridge = collabRef.current;
    await earlier;
    if (!bridge) return;
    // Per-slide readout through the binding authority (ADR-0030 stage B, #159) — the catalog-free
    // serialize dropped a closing-vocabulary slide's title, so the host would parse a title-less md.
    const markdownOf = (slide: SlideIR, index: number, count: number) =>
      slideMarkdown({ ...slide, layout: readoutLayout(slide, index, count, catalog) }, catalog, templateData); // = export's layout, unknown pins included (#435)
    const told = await queue.current.send(
      bridge.docId,
      (index, slide, count) => bridge.sendSlideMarkdown(index, markdownOf(slide, index, count)),
      () => collabRef.current?.docId === bridge.docId,
    );
    for (const r of told) bridge.notify(r.stale ? i18n.t("collab.editWaiting") : (r.message ?? i18n.t("controller.slideEditSendFailed")));
  }, [catalog, templateData, collabRef]);
  const flush = useCallback(() => (inFlight.current = send(inFlight.current.catch(() => {}))), [send]);
  /** #1012: every edit typed so far has reached the host (before the document is taken back from it). */
  const flushHostEdits = useCallback(async () => void (await flush()), [flush]);

  // Leaving a tab sends its edits first, with that tab's own bridge and template (cleanups run before the effects that
  // point the refs at the new tab) — or they would land in whichever document is in front when the timer fires.
  const flushRef = useRef(flush);
  useEffect(() => () => void flushRef.current(), [activeId]);
  useEffect(() => { flushRef.current = flush; }, [flush]);

  const later = useCallback((ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushRef.current(), ms);
  }, []);

  const scheduleHostSend = useCallback((index: number, slide: SlideIR, immediate: boolean) => {
    const bridge = collabRef.current;
    if (!bridge) return;
    queue.current.put(bridge.docId, index, slide, deckRef.current?.slides[index], deckRef.current?.slides.length ?? 1);
    if (immediate) void flush();
    else later(PAUSE_MS);
  }, [collabRef, deckRef, flush, later]);

  /** A deck came from the host: the unsent edits go on top, each on its own slide (#1019). `last` = the document comes back
   *  for good (#1012): they stay on the deck and nothing is sent any more. */
  const mergeUnsentEdits = useCallback((docId: string, next: DeckIR, last = false): DeckIR => {
    const { deck, lost } = queue.current.merge(docId, next);
    if (lost) collabRef.current?.notify(i18n.t("collab.editLost"));
    if (last) queue.current.forget(docId);
    else if (queue.current.waits(docId) && !timer.current) later(PAUSE_MS); // refused before: this deck is what it waited for
    return deck;
  }, [collabRef, later]);

  return { scheduleHostSend, flushHostEdits, mergeUnsentEdits };
}
