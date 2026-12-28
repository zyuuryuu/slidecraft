/**
 * useFileKeys.ts — Ctrl/⌘+S (save), Ctrl/⌘+Shift+S (save as), Ctrl/⌘+O (open), as every desktop app has them. A key that
 * does nothing here still stops the browser's own "save page" / "open file".
 */
import { useEffect, useRef } from "react";

/** The Markdown field hands its text over 300 ms after the last key: save what is on screen, not what was. */
const SETTLE_MS = 350;

export interface FileKeys { save: () => void; saveAs: () => void; open: () => void }

/** `keys` = null while a dialog that is not the document itself is in front. */
export function useFileKeys(keys: FileKeys | null): void {
  const latest = useRef(keys);
  useEffect(() => { latest.current = keys; });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k !== "s" && k !== "o") return;
      e.preventDefault();
      if (!latest.current || e.repeat) return;
      if (k === "o") return latest.current.open();
      const as = e.shiftKey;
      clearTimeout(timer);
      timer = setTimeout(() => (as ? latest.current?.saveAs() : latest.current?.save()), SETTLE_MS);
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); clearTimeout(timer); };
  }, []);
}
