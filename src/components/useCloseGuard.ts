/**
 * useCloseGuard.ts — ask before unsaved work is lost (#1033): closing the window, closing a tab, leaving the page.
 *
 * One question per unsaved document (save / don't save / cancel — the usual desktop convention), in tab order. Cancel,
 * backing out of the save dialog, or a failed save stops the whole close; whatever was saved before that stays saved.
 *  - Desktop window: Tauri's onCloseRequested. Once a listener exists the window only closes through destroy().
 *    On macOS every quit (⌘Q, Dock, log out) also arrives here, and the system waits: when the window stays open we must
 *    say so with quitCancelled() (src-tauri/src/app_quit.rs).
 *  - beforeunload (a page can only show the browser's own prompt): the web demo, and a reload in the desktop webview.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import i18n from "../i18n";
import { runningInTauri } from "../ipc/commands";
import { bringToFront, quitCancelled } from "../ipc/app-quit";
import { isUnsaved } from "./unsaved";
import { forgetCopies } from "./useRecovery";
import { tabTitle } from "./tab-title";
import type { DocState, SavedMark } from "./useDocumentStore";

export type CloseAnswer = "save" | "discard" | "cancel";
/** The question on screen: which document. */
export interface CloseAsk { title: string; slideCount: number }

export interface CloseGuardArgs {
  docs: DocState[];
  closeDoc: (id: string) => void;
  markSaved: (id: string, mark: SavedMark) => void;
  /** Resolves false when the user backs out of the save dialog. */
  saveDoc: (doc: DocState) => Promise<boolean>;
  /** A shared doc with the host's latest content: its tab may be behind what an AI did. Rejects when unknown → we ask. */
  readShared: (doc: DocState) => Promise<DocState>;
  notify: (message: string) => void;
}

export interface CloseGuard {
  ask: CloseAsk | null;
  answer: (a: CloseAnswer) => void;
  requestCloseDoc: (id: string) => void;
}

export function useCloseGuard(args: CloseGuardArgs): CloseGuard {
  const [ask, setAsk] = useState<CloseAsk | null>(null);
  const resolveRef = useRef<((a: CloseAnswer) => void) | null>(null);
  const busyRef = useRef(false);
  const latest = useRef(args); // the window listener is registered once and must see today's docs
  useEffect(() => { latest.current = args; });

  const answer = useCallback((a: CloseAnswer) => {
    setAsk(null);
    resolveRef.current?.(a);
    resolveRef.current = null;
  }, []);

  /** True = nothing left to lose in these docs. `beforeAsk` runs once per question. */
  const settle = useCallback(async (ids: string[], beforeAsk?: () => void): Promise<boolean> => {
    for (const id of ids) {
      const { docs, readShared, saveDoc, markSaved, notify } = latest.current;
      const tab = docs.find((d) => d.id === id);
      if (!tab) continue;
      const now = () => (tab.hostDocId ? readShared(tab).catch((): DocState => ({ ...tab, saved: null })) : Promise.resolve(tab));
      const doc = await now();
      if (!isUnsaved(doc)) continue;
      beforeAsk?.();
      const a = await new Promise<CloseAnswer>((resolve) => {
        resolveRef.current = resolve;
        setAsk({ title: tabTitle(doc), slideCount: doc.history.present?.slides.length ?? 0 });
      });
      if (a === "cancel") return false;
      if (a === "discard") continue;
      try {
        const last = await now(); // an AI may have gone on while the question was on screen
        if (!(await saveDoc(last))) return false;
        markSaved(id, { deck: last.history.present, templateData: last.templateData });
      } catch (e) {
        notify(i18n.t("closeGuard.saveFailed", { error: e instanceof Error ? e.message : String(e) }));
        return false;
      }
    }
    return true;
  }, []);

  /** One close at a time: a second × while we ask does nothing. Resolves true once closed. */
  const run = useCallback(async (ids: string[], close: () => void | Promise<void>, beforeAsk?: () => void): Promise<boolean> => {
    if (busyRef.current) {
      beforeAsk?.(); // the question is already up: show it
      return false;
    }
    busyRef.current = true;
    try {
      if (!(await settle(ids, beforeAsk))) return false;
      await close();
      return true;
    } finally {
      busyRef.current = false;
    }
  }, [settle]);

  const requestCloseDoc = useCallback((id: string) => void run([id], () => latest.current.closeDoc(id)), [run]);

  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => { if (latest.current.docs.some(isUnsaved)) e.preventDefault(); };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, []);

  useEffect(() => {
    if (!runningInTauri()) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const win = getCurrentWindow();
      const un = await win.onCloseRequested(async (e) => {
        e.preventDefault();
        let closed = false;
        try {
          // Best effort: if the window can't be raised, the question is still there.
          closed = await run(latest.current.docs.map((d) => d.id), async () => { await forgetCopies(); await win.destroy(); }, () => void bringToFront().catch(() => {}));
        } finally {
          if (!closed) await quitCancelled();
        }
      });
      if (cancelled) un(); else unlisten = un;
    })();
    return () => { cancelled = true; unlisten?.(); };
  }, [run]);

  return { ask, answer, requestCloseDoc };
}
