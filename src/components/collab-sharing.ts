/**
 * collab-sharing.ts — #1012 (ADR-0047 D4): handing ONE document to the AI and taking it back, without React. Starting
 * is the open_project the first seed uses (collab-seed.ts); ending asks the host for the document's final content and
 * removes it there in one step (end_document_sharing), so the tab keeps every change the AI made up to that moment.
 */
import { bundleProject, openProject } from "../engine/project-io";
import { bytesToBase64 } from "./collab-seed";
import type { DeckIR } from "../engine/slide-schema";
import type { TemplateData } from "../engine/template-loader";

type CallTool = <T = unknown>(name: string, args?: Record<string, unknown>) => Promise<T>;

/** What a tab holds of a document. */
export interface DocContent {
  deck: DeckIR;
  template: TemplateData;
  templateName: string;
}

/** Load a document onto the host as a new shared one; returns its docId. Throws with the host's reason. */
export async function startSharing(callTool: CallTool, doc: DocContent): Promise<string> {
  const bytes = await bundleProject(doc.deck, doc.template, { templateName: doc.templateName, savedAt: new Date().toISOString() });
  const r = await callTool<{ docId?: string; error?: string }>("open_project", { dataBase64: bytesToBase64(bytes) });
  if (!r?.docId) throw new Error(r?.error ?? "open_project returned no docId");
  return r.docId;
}

/** End sharing a document; returns its final content. Throws with the host's reason (then it is still shared). */
export async function endSharing(callTool: CallTool, docId: string): Promise<DocContent> {
  const r = await callTool<{ ok?: boolean; dataBase64?: string; error?: string }>("end_document_sharing", { docId });
  if (!r?.dataBase64) throw new Error(r?.error ?? "end_document_sharing returned no content");
  const { deck, template, meta } = await openProject(Uint8Array.from(atob(r.dataBase64), (c) => c.charCodeAt(0)));
  return { deck, template, templateName: meta.templateName ?? "" };
}

/** Which documents left the host since the last list (closed by the AI, or the host was restarted). A document counts
 *  only once it was seen: one that is being opened right now is not "gone". */
export function goneDocs(seen: ReadonlySet<string>, listed: ReadonlyArray<{ docId: string }>): string[] {
  const now = new Set(listed.map((d) => d.docId));
  return [...seen].filter((id) => !now.has(id));
}
