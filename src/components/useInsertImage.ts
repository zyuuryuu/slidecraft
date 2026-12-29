/**
 * useInsertImage.ts — an image pasted (⌘/Ctrl+V) or dropped goes onto the current slide as a data URI, and the human is told
 * what happened: that it is there, or why it is not (#1307).
 */
import { useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";

/** What became of the image. `shared`: the document is shared with an AI, where no image can be added. */
export type InsertedImage = "inserted" | "shared" | "no-slide";
type InsertImage = (src: string, alt?: string, aspect?: number) => InsertedImage;

/** Measure an image's intrinsic aspect (w/h) from a data URL, for aspect-lock + cover cropping (案B).
 *  Resolves undefined if it can't decode (e.g. SVG without intrinsic size) — the image still inserts. */
function measureImageAspect(dataUrl: string): Promise<number | undefined> {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => res(im.naturalWidth && im.naturalHeight ? im.naturalWidth / im.naturalHeight : undefined);
    im.onerror = () => res(undefined);
    im.src = dataUrl;
  });
}

/** Handles paste by itself; returns the handler for a dropped image. */
export function useInsertImage(insert: InsertImage, notify: (message: string) => void): (url: string) => Promise<void> {
  const { t } = useTranslation();
  const add = useCallback(async (url: string, done: string) => {
    const r = insert(url, "", await measureImageAspect(url));
    notify(r === "inserted" ? done : t(r === "shared" ? "app.imageWhileShared" : "app.imageNoSlide"));
  }, [insert, notify, t]);

  // Only an IMAGE clipboard item is taken; a text paste (into the editor / fields) falls through untouched.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      for (const item of e.clipboardData?.items ?? []) {
        const blob = item.type.startsWith("image/") ? item.getAsFile() : null;
        if (!blob) continue;
        e.preventDefault();
        const reader = new FileReader();
        reader.onload = () => { if (typeof reader.result === "string") void add(reader.result, t("app.imagePasted")); };
        reader.readAsDataURL(blob);
        return;
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [add, t]);

  return useCallback((url: string) => add(url, t("app.imageInserted")), [add, t]);
}
