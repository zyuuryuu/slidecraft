/**
 * save-document.ts — write one document to a file the user picks. The one path for 📁「プロジェクトを保存」 and for
 * "save before closing" (#1033). Resolves false when the user backs out of the save dialog.
 */
import { bundleProject, PROJECT_EXT } from "../engine/project-io";
import { saveBinaryFile, saveTextFile } from "../ipc/commands";
import type { DocState } from "./useDocumentStore";
import type { DeckIR } from "../engine/slide-schema";
import type { TemplateData } from "../engine/template-loader";

/** Deck + template in one self-contained .scft (reopens losslessly). */
export async function saveProjectFile(deck: DeckIR, templateData: TemplateData, templateName: string, filePath: string | null): Promise<boolean> {
  const bytes = await bundleProject(deck, templateData, { templateName, savedAt: new Date().toISOString() });
  const base = (filePath ?? "project").replace(/\.[^./\\]+$/, "");
  return saveBinaryFile(bytes, `${base}.${PROJECT_EXT}`, [PROJECT_EXT], "SlideCraft Project");
}

/** Any tab, not only the active one. A draft that does not parse has no deck → its Markdown text is what gets saved. */
export async function saveDocument(doc: DocState): Promise<boolean> {
  const deck = doc.history.present;
  if (deck && doc.templateData) return saveProjectFile(deck, doc.templateData, doc.templateName, doc.filePath);
  return saveTextFile(doc.mdText, doc.filePath ?? "slidecraft.md");
}
