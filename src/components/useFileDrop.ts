/**
 * useFileDrop.ts — files dropped on the window: a project opens in a tab, a .pptx / .potx becomes the template, an image
 * goes onto the current slide. Desktop: Tauri takes the drop over (HTML5 'drop' does not fire) and lets fs read the
 * dropped paths. Browser: images only. (Native HTML5 file drop is unreliable in the Tauri webviews: same reason the
 * slide reorder uses pointer events.)
 */
import { useEffect, useRef } from "react";
import i18n from "../i18n";
import { runningInTauri } from "../ipc/commands";
import { isTemplateFile } from "../shared/template-file";

const IMG_MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", bmp: "image/bmp" };
const extOf = (path: string): string => path.split(".").pop()?.toLowerCase() ?? "";

export interface FileDrop {
  openProject: (path: string) => Promise<void>;
  importTemplate: (picked: { name: string; bytes: Uint8Array }) => Promise<void>;
  /** `url` = a data URI. */
  insertImage: (url: string) => Promise<void>;
  /** A dialog is in front: a drop then changes nothing behind it. */
  blocked: boolean;
  notify: (message: string) => void;
}

async function dropPaths(paths: string[], d: FileDrop): Promise<void> {
  const projects = paths.filter((p) => extOf(p) === "scft");
  for (const p of projects) await d.openProject(p); // several projects: one tab each
  if (projects.length) return;
  const template = paths.find(isTemplateFile);
  const image = paths.find((p) => IMG_MIME[extOf(p)]);
  const path = template ?? image;
  if (!path) return d.notify(i18n.t("app.dropUnknown"));
  const { readFile } = await import("@tauri-apps/plugin-fs");
  try {
    const bytes = await readFile(path);
    if (template) return await d.importTemplate({ name: path.split(/[\\/]/).pop() ?? path, bytes });
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    await d.insertImage(`data:${IMG_MIME[extOf(path)]};base64,${btoa(bin)}`); // one image per drop
  } catch (e) {
    d.notify(template ? i18n.t("deckIo.openFailed", { error: e instanceof Error ? e.message : String(e) }) : i18n.t("app.imageLoadFailed"));
  }
}

export function useFileDrop(drop: FileDrop): void {
  const latest = useRef(drop);
  useEffect(() => { latest.current = drop; });
  useEffect(() => {
    if (runningInTauri()) {
      let unlisten: (() => void) | undefined;
      let cancelled = false;
      void (async () => {
        const { getCurrentWebview } = await import("@tauri-apps/api/webview");
        const un = await getCurrentWebview().onDragDropEvent((e) => {
          if (e.payload.type === "drop" && e.payload.paths.length && !latest.current.blocked) void dropPaths(e.payload.paths, latest.current);
        });
        if (cancelled) un(); else unlisten = un;
      })();
      return () => { cancelled = true; unlisten?.(); };
    }
    const onDragOver = (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); };
    const onDrop = (e: DragEvent) => {
      const image = Array.from(e.dataTransfer?.files ?? []).find((f) => f.type.startsWith("image/"));
      if (!image) return;
      e.preventDefault();
      const reader = new FileReader();
      reader.onload = () => { if (typeof reader.result === "string") void latest.current.insertImage(reader.result); };
      reader.readAsDataURL(image);
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => { window.removeEventListener("dragover", onDragOver); window.removeEventListener("drop", onDrop); };
  }, []);
}
