/**
 * browser-guard.ts — the desktop app is a web page in a window, and the window still answers to browser commands:
 * F5 / Ctrl+R (reload) threw every open document away without asking, Ctrl+P printed the app's own buttons, and the
 * right-click menu offered both. Text fields and selected text keep their menu (paste, copy).
 */
const EDITABLE = "input, textarea, [contenteditable]:not([contenteditable='false'])";

function isBrowserCommand(e: KeyboardEvent): boolean {
  if (e.key === "F5") return true;
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
  const k = e.key.toLowerCase();
  return k === "r" || k === "p";
}

/** Returns the way to undo it. */
export function guardBrowserCommands(w: Window = window): () => void {
  const onKey = (e: KeyboardEvent) => { if (isBrowserCommand(e)) e.preventDefault(); };
  const onMenu = (e: MouseEvent) => {
    const inField = e.target instanceof Element && e.target.closest(EDITABLE);
    if (!inField && !w.getSelection()?.toString()) e.preventDefault();
  };
  w.addEventListener("keydown", onKey, true); // capture: nothing in the page can hide the key from this
  w.addEventListener("contextmenu", onMenu);
  return () => { w.removeEventListener("keydown", onKey, true); w.removeEventListener("contextmenu", onMenu); };
}
