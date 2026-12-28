/**
 * save-document.ts — write one document to a file. The one path for 📁「プロジェクトを保存」, Ctrl+S and "save before
 * closing" (#1033). A project that came from a file goes back to that file; anything else asks where.
 */
import { bundleProject, PROJECT_EXT } from "../engine/project-io";
import { overwriteFile, runningInTauri, saveBinaryFile, saveTextFile } from "../ipc/commands";
import { tabTitle } from "./tab-title";
import type { DocState } from "./useDocumentStore";
import type { DeckIR } from "../engine/slide-schema";
import type { TemplateData } from "../engine/template-loader";

/** The file's name without folder and extension: what a title or another file name may carry. */
export const fileStem = (path: string): string => stripExt(path.split(/[\\/]/).pop() ?? path);

/** Same folder, same name, no extension: a save dialog that starts from it opens beside the source file. */
export const stripExt = (path: string): string => path.replace(/\.[^./\\]+$/, "");

/** The .scft on this PC that saving writes to without asking; null = ask (never saved, a Markdown source, a browser). */
export function projectFileOf(filePath: string | null): string | null {
  return runningInTauri() && filePath && /[\\/]/.test(filePath) && filePath.toLowerCase().endsWith(`.${PROJECT_EXT}`) ? filePath : null;
}

/** Characters Windows does not take in a file name. */
export const safeName = (s: string): string => s.replace(/[\\/:*?"<>|\s]+/g, " ").trim().slice(0, 60);

export interface ProjectSource { deck: DeckIR; templateData: TemplateData; templateName: string; filePath: string | null; title: string }

/** Deck + template in one self-contained .scft (reopens losslessly). Returns the file it wrote and the time
 *  written in it, or null when the user backs out. */
export async function saveProjectFile(p: ProjectSource, askWhere = false): Promise<{ path: string; savedAt: string } | null> {
  const savedAt = new Date().toISOString();
  const bytes = await bundleProject(p.deck, p.templateData, { templateName: p.templateName, savedAt });
  const known = projectFileOf(p.filePath);
  if (known && !askWhere) {
    await overwriteFile(known, bytes);
    return { path: known, savedAt };
  }
  const base = p.filePath ? stripExt(p.filePath) : safeName(p.title) || "project";
  const path = await saveBinaryFile(bytes, `${base}.${PROJECT_EXT}`, [PROJECT_EXT], "SlideCraft Project");
  return path ? { path, savedAt } : null;
}

/** Any tab, not only the active one. A draft that does not parse has no deck → its Markdown text is what gets saved.
 *  Resolves false when the user backs out of the save dialog. */
export async function saveDocument(doc: DocState): Promise<boolean> {
  const deck = doc.history.present;
  if (deck && doc.templateData) return !!(await saveProjectFile({ ...doc, deck, templateData: doc.templateData, title: tabTitle(doc) }));
  return !!(await saveTextFile(doc.mdText, doc.filePath ?? "slidecraft.md"));
}
