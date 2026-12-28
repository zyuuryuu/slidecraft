/**
 * useRecovery.ts — keeps a copy of every unsaved document (ipc/recovery-store.ts) and offers the ones a crash left behind.
 *
 * A copy is written a few seconds after the last change, and at least every MAX_WAIT_MS while changes go on. It goes away as
 * soon as the document is saved, its tab is closed, or the app is closed (useCloseGuard has asked by then).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import i18n from "../i18n";
import { bundleProject, openProject } from "../engine/project-io";
import { adoptCopy, endRecovery, listCopies, readCopy, removeCopy, writeCopy, type RecoveryCopy } from "../ipc/recovery-store";
import { runningInTauri } from "../ipc/commands";
import { deckMarkdownForTemplate } from "./deck-markdown";
import { tabTitle } from "./tab-title";
import { isUnsaved } from "./unsaved";
import type { DeckIR } from "../engine/slide-schema";
import type { TemplateData } from "../engine/template-loader";
import type { DocState } from "./useDocumentStore";

export const QUIET_MS = 3000;
export const MAX_WAIT_MS = 20_000;

/** The copy on disk of an open document, and what it holds. */
interface Kept { file: string; deck: DeckIR | null; templateData: TemplateData | null }
/** Before the window closes on purpose. Never holds the close up for long. */
export async function forgetCopies(): Promise<void> {
  await Promise.race([endRecovery().catch(() => {}), new Promise((r) => setTimeout(r, 2000))]);
}

export interface RecoveryArgs {
  docs: DocState[];
  openDoc: (init: { deck: DeckIR; templateData: TemplateData; templateName: string; mdText: string; filePath: string | null; title?: string; unsaved: true }) => string;
  notify: (message: string) => void;
}
export interface Recovery {
  /** What the last session left, or null when there is nothing to ask. */
  offer: RecoveryCopy[] | null;
  restore: () => Promise<void>;
  discard: () => Promise<void>;
}

export function useRecovery({ docs, openDoc, notify }: RecoveryArgs): Recovery {
  const [offer, setOffer] = useState<RecoveryCopy[] | null>(null);
  const latest = useRef(docs);
  useEffect(() => { latest.current = docs; });

  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    listCopies().then((c) => { if (c.length) setOffer(c); }, () => {}); // no folder to read: nothing to offer
  }, []);

  const keptRef = useRef(new Map<string, Kept>()); // document id → its copy
  const told = useRef(false);
  const write = useCallback(async () => {
    const [open, kept] = [latest.current, keptRef.current];
    for (const [id, k] of [...kept]) {
      const d = open.find((x) => x.id === id);
      if (d && isUnsaved(d)) continue;
      kept.delete(id);
      await removeCopy(k.file);
    }
    for (const d of open) {
      const { history: { present: deck }, templateData } = d;
      const k = kept.get(d.id);
      if (!deck?.slides.length || !templateData || !isUnsaved(d) || (k?.deck === deck && k.templateData === templateData)) continue;
      try {
        const bytes = await bundleProject(deck, templateData, { templateName: d.templateName, savedAt: new Date().toISOString() });
        const file = await writeCopy(d.id, bytes, { title: tabTitle(d), filePath: d.filePath }, k?.file);
        if (file) kept.set(d.id, { file, deck, templateData });
      } catch (e) {
        if (!told.current) notify(i18n.t("recovery.keepFailed", { error: e instanceof Error ? e.message : String(e) }));
        told.current = true; // once: it would come back with every change
      }
    }
  }, [notify]);

  const writing = useRef<Promise<void>>(Promise.resolve()); // one round at a time
  const waitingSince = useRef<number | null>(null);
  useEffect(() => {
    if (!runningInTauri()) return;
    waitingSince.current ??= Date.now();
    const wait = Math.max(0, Math.min(QUIET_MS, waitingSince.current + MAX_WAIT_MS - Date.now()));
    const id = setTimeout(() => { waitingSince.current = null; writing.current = writing.current.then(write); }, wait);
    return () => clearTimeout(id);
  }, [docs, write]);

  const restore = useCallback(async () => {
    const copies = offer ?? [];
    setOffer(null);
    for (const c of copies) {
      try {
        const { deck, template, meta } = await openProject(await readCopy(c.file));
        const id = openDoc({ deck, templateData: template, templateName: meta.templateName, mdText: deckMarkdownForTemplate(deck, template), filePath: c.filePath, title: c.title || undefined, unsaved: true });
        adoptCopy(c.file);
        keptRef.current.set(id, { file: c.file, deck, templateData: template }); // still its copy, until it is saved or changed
      } catch (e) {
        notify(i18n.t("recovery.openFailed", { name: c.title, error: e instanceof Error ? e.message : String(e) }));
      }
    }
  }, [offer, openDoc, notify]);

  const discard = useCallback(async () => {
    const copies = offer ?? [];
    setOffer(null);
    for (const c of copies) await removeCopy(c.file);
  }, [offer]);

  return { offer, restore, discard };
}
